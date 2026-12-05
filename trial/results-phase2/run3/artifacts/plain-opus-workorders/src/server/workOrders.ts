import { randomUUID } from "node:crypto";
import express from "express";
import type { Request } from "express";
import { and, asc, count, eq, getTableColumns, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { comments } from "../db/comments.ts";
import { files } from "../db/files.ts";
import { locations } from "../db/locations.ts";
import { workOrders } from "../db/workOrders.ts";
import {
  MOVES,
  PRIORITIES,
  STATUSES,
  dueFrom,
  formatNumber,
  isClosed,
  workOrderCreateSchema,
  workOrderUpdateSchema,
  type Move,
  type Priority,
  type WorkOrder,
} from "../shared/workOrders.ts";
import { HttpError, getCaller, isSupervisor, parseBody, requireCaller, requireSupervisor } from "./http.ts";

type Row = typeof workOrders.$inferSelect & { commentCount: number };

export function toWorkOrder(r: Row): WorkOrder {
  return {
    id: r.id,
    number: formatNumber(r.seq),
    locationId: r.locationId,
    title: r.title,
    details: r.details,
    priority: r.priority as WorkOrder["priority"],
    photo: r.photo,
    status: r.status as WorkOrder["status"],
    reportedBy: r.reportedBy,
    assigneeId: r.assigneeId,
    createdAt: r.createdAt.toISOString(),
    dueBy: r.dueBy.toISOString(),
    closedAt: r.closedAt ? r.closedAt.toISOString() : null,
    commentCount: Number(r.commentCount),
  };
}

function listParam(req: Request, key: string): string[] {
  const v = (req.query as Record<string, unknown>)[key];
  if (v === undefined) return [];
  const arr = Array.isArray(v) ? v : [v];
  return arr
    .flatMap((x) => (typeof x === "string" ? x.split(",") : []))
    .map((s) => s.trim())
    .filter(Boolean);
}

function oneParam(req: Request, key: string): string | undefined {
  const v = (req.query as Record<string, unknown>)[key];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" && s.trim() !== "" ? s.trim() : undefined;
}

function intParam(req: Request, key: string, fallback: number, min: number, max: number): number {
  const s = oneParam(req, key);
  if (s === undefined) return fallback;
  if (!/^\d+$/.test(s)) throw new HttpError(400, `${key} must be a whole number`);
  const n = Number(s);
  if (n < min || n > max) throw new HttpError(400, `${key} must be from ${min} to ${max}`);
  return n;
}

function dateParam(req: Request, key: string): Date | undefined {
  const s = oneParam(req, key);
  if (s === undefined) return undefined;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `${key} must be a date and time`);
  return d;
}

function likePattern(word: string): string {
  return `%${word.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
}

export function workOrdersRouter(db: Db) {
  const router = express.Router();

  const commentCount = sql<number>`(select count(*)::int from ${comments} where ${comments.workOrderId} = ${workOrders.id})`;
  const columns = { ...getTableColumns(workOrders), commentCount };

  async function loadRow(id: string): Promise<Row> {
    const [row] = await db.select(columns).from(workOrders).where(eq(workOrders.id, id));
    if (!row) throw new HttpError(404, `Work order ${id} not found`);
    return row;
  }

  async function assertLocation(id: string) {
    const [row] = await db.select({ id: locations.id }).from(locations).where(eq(locations.id, id));
    if (!row) throw new HttpError(400, `Unknown location ${id}`);
  }

  async function assertPhoto(id: string) {
    const [row] = await db
      .select({ id: files.id, isImage: files.isImage })
      .from(files)
      .where(eq(files.id, id));
    if (!row) throw new HttpError(400, `Unknown photo ${id}: upload it to /files first`);
    if (!row.isImage) throw new HttpError(400, "The photo must be an image");
  }

  router.get("/", async (req, res) => {
    const conds: SQL[] = [];

    const statuses = listParam(req, "status");
    for (const s of statuses) {
      if (!(STATUSES as readonly string[]).includes(s)) throw new HttpError(400, `Unknown status ${s}`);
    }
    if (statuses.length) conds.push(inArray(workOrders.status, statuses));

    const priorities = listParam(req, "priority");
    for (const p of priorities) {
      if (!(PRIORITIES as readonly string[]).includes(p)) throw new HttpError(400, `Unknown priority ${p}`);
    }
    if (priorities.length) conds.push(inArray(workOrders.priority, priorities));

    const locationIds = listParam(req, "locationId");
    if (locationIds.length) conds.push(inArray(workOrders.locationId, locationIds));

    const assignees = listParam(req, "assigneeId").map((a) => {
      if (a !== "me") return a;
      const caller = getCaller(req);
      if (!caller) throw new HttpError(401, "Sign in first: assigneeId=me needs the x-user-id header");
      return caller.id;
    });
    if (assignees.length) conds.push(inArray(workOrders.assigneeId, assignees));

    const from = dateParam(req, "dueBy.gte");
    if (from) conds.push(gte(workOrders.dueBy, from));
    const to = dateParam(req, "dueBy.lt");
    if (to) conds.push(lt(workOrders.dueBy, to));

    const words = (oneParam(req, "q") ?? "").split(/\s+/).filter(Boolean);
    for (const w of words) {
      const pat = likePattern(w);
      conds.push(sql`(${workOrders.title} ilike ${pat} or coalesce(${workOrders.details}, '') ilike ${pat})`);
    }

    const limit = intParam(req, "limit", 25, 1, 1000);
    const offset = intParam(req, "offset", 0, 0, Number.MAX_SAFE_INTEGER);
    const where = conds.length ? and(...conds) : undefined;

    const rows = await db
      .select(columns)
      .from(workOrders)
      .where(where)
      .orderBy(asc(workOrders.dueBy), asc(workOrders.seq))
      .limit(limit)
      .offset(offset);
    const [totalRow] = await db.select({ n: count() }).from(workOrders).where(where);
    res.json({ items: rows.map(toWorkOrder), total: Number(totalRow?.n ?? 0) });
  });

  router.get("/:id", async (req, res) => {
    res.json(toWorkOrder(await loadRow(req.params.id)));
  });

  router.get("/:id/comments", async (req, res) => {
    const wo = await loadRow(req.params.id);
    const rows = await db
      .select()
      .from(comments)
      .where(eq(comments.workOrderId, wo.id))
      .orderBy(asc(comments.createdAt));
    res.json(rows.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() })));
  });

  router.post("/", async (req, res) => {
    const caller = requireCaller(req);
    const body = parseBody(workOrderCreateSchema, req.body);
    await assertLocation(body.locationId);
    const photo = body.photo ?? null;
    if (photo) await assertPhoto(photo);
    const priority: Priority = body.priority ?? "normal";
    const createdAt = new Date();
    const id = randomUUID();
    await db.insert(workOrders).values({
      id,
      locationId: body.locationId,
      title: body.title,
      details: body.details ? body.details : null,
      priority,
      photo,
      status: "reported",
      reportedBy: caller.id,
      assigneeId: null,
      createdAt,
      dueBy: dueFrom(createdAt, priority),
      closedAt: null,
    });
    res.status(201).json(toWorkOrder(await loadRow(id)));
  });

  router.patch("/:id", async (req, res) => {
    const caller = requireCaller(req);
    const wo = await loadRow(req.params.id);
    const body = parseBody(workOrderUpdateSchema, req.body);

    const touchesContent =
      body.title !== undefined ||
      body.details !== undefined ||
      body.locationId !== undefined ||
      body.photo !== undefined;
    const priorityChange = body.priority !== undefined && body.priority !== wo.priority;

    if (touchesContent && !isSupervisor(caller) && caller.id !== wo.reportedBy) {
      throw new HttpError(403, "Only whoever reported this work order or a supervisor may change it");
    }
    if (priorityChange && !isSupervisor(caller)) {
      throw new HttpError(403, "Only a supervisor may change how urgent a work order is");
    }
    if ((touchesContent || priorityChange) && isClosed(wo.status)) {
      throw new HttpError(409, `This work order is ${wo.status} and can no longer change`);
    }
    if (touchesContent && wo.status !== "reported" && wo.status !== "assigned") {
      throw new HttpError(409, "Work has started on this work order, so it can no longer be changed");
    }

    const changes: Partial<typeof workOrders.$inferInsert> = {};
    if (body.title !== undefined) changes.title = body.title;
    if (body.details !== undefined) changes.details = body.details ? body.details : null;
    if (body.locationId !== undefined) {
      await assertLocation(body.locationId);
      changes.locationId = body.locationId;
    }
    if (body.photo !== undefined) {
      if (body.photo) await assertPhoto(body.photo);
      changes.photo = body.photo;
    }
    if (priorityChange && body.priority) {
      changes.priority = body.priority;
      changes.dueBy = dueFrom(wo.createdAt, body.priority);
    }
    if (Object.keys(changes).length > 0) {
      await db.update(workOrders).set(changes).where(eq(workOrders.id, wo.id));
    }
    res.json(toWorkOrder(await loadRow(wo.id)));
  });

  router.delete("/:id", async (req, res) => {
    requireSupervisor(req);
    const wo = await loadRow(req.params.id);
    await db.delete(comments).where(eq(comments.workOrderId, wo.id));
    await db.delete(workOrders).where(eq(workOrders.id, wo.id));
    res.status(204).end();
  });

  router.post("/:id/:move", async (req, res) => {
    const move = req.params.move as Move;
    if (!(MOVES as readonly string[]).includes(move)) {
      throw new HttpError(404, `Not found: POST ${req.originalUrl}`);
    }
    const caller = requireCaller(req);
    const wo = await loadRow(req.params.id);
    const now = new Date();
    const changes: Partial<typeof workOrders.$inferInsert> = {};

    if (move === "cancel") {
      const sup = isSupervisor(caller);
      if (!sup && caller.id !== wo.reportedBy) {
        throw new HttpError(403, "Only a supervisor or whoever reported it may cancel a work order");
      }
      if (isClosed(wo.status)) throw new HttpError(409, `This work order is already ${wo.status}`);
      if (!sup && wo.status !== "reported") {
        throw new HttpError(409, "Somebody has taken this work order; only a supervisor may cancel it now");
      }
      changes.status = "cancelled";
    } else if (move === "take") {
      if (caller.role !== "technician") throw new HttpError(403, "Only a technician may take a work order");
      if (wo.status !== "reported") {
        throw new HttpError(409, `Only a reported work order can be taken; this one is ${wo.status}`);
      }
      changes.status = "assigned";
      changes.assigneeId = caller.id;
    } else {
      if (caller.role !== "technician") {
        throw new HttpError(403, "Only the technician who took this work order may do this");
      }
      if (wo.assigneeId !== null && wo.assigneeId !== caller.id) {
        throw new HttpError(403, "This work order belongs to another technician");
      }
      const allowedFrom: Record<Exclude<Move, "take" | "cancel">, string> = {
        release: "assigned",
        start: "assigned",
        hold: "in-progress",
        resume: "on-hold",
        finish: "in-progress",
      };
      if (wo.status !== allowedFrom[move] || wo.assigneeId !== caller.id) {
        throw new HttpError(409, `Cannot ${move} a work order that is ${wo.status}`);
      }
      if (move === "release") {
        changes.status = "reported";
        changes.assigneeId = null;
      } else if (move === "start" || move === "resume") {
        changes.status = "in-progress";
      } else if (move === "hold") {
        changes.status = "on-hold";
      } else {
        changes.status = "done";
        changes.closedAt = now;
      }
    }

    const updated = await db
      .update(workOrders)
      .set(changes)
      .where(and(eq(workOrders.id, wo.id), eq(workOrders.status, wo.status)))
      .returning({ id: workOrders.id });
    if (updated.length === 0) throw new HttpError(409, "The work order changed meanwhile; try again");
    res.json(toWorkOrder(await loadRow(wo.id)));
  });

  return router;
}
