import { Router, type Request } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { comments, files, locations, workOrders } from "../db/schema.ts";
import {
  DUE_MS,
  EDITABLE_STATUSES,
  MOVES,
  MOVES_FROM,
  MOVE_TARGET,
  PRIORITIES,
  STATUSES,
  formatNumber,
  workOrderCreateSchema,
  workOrderUpdateSchema,
  type Move,
  type Priority,
  type Status,
  type WorkOrder,
} from "../shared/workOrders.ts";
import type { Comment } from "../shared/comments.ts";
import {
  badRequest,
  caller,
  conflict,
  forbidden,
  iso,
  notFound,
  parseBody,
  requireSupervisor,
  requireUser,
  unauthorized,
} from "./http.ts";

const commentCount = sql<number>`(select count(*)::int from "comments" c where c."work_order_id" = "work_orders"."id")`;

type Row = typeof workOrders.$inferSelect & { commentCount: number };

export function toWorkOrder(row: Row): WorkOrder {
  return {
    id: row.id,
    number: formatNumber(row.seq),
    locationId: row.locationId,
    title: row.title,
    details: row.details,
    priority: row.priority as Priority,
    photo: row.photo,
    status: row.status as Status,
    reportedBy: row.reportedBy,
    assigneeId: row.assigneeId,
    createdAt: iso(row.createdAt)!,
    dueBy: iso(row.dueBy)!,
    closedAt: iso(row.closedAt),
    commentCount: Number(row.commentCount),
  };
}

export function toComment(row: typeof comments.$inferSelect): Comment {
  return {
    id: row.id,
    workOrderId: row.workOrderId,
    body: row.body,
    authorId: row.authorId,
    createdAt: iso(row.createdAt)!,
  };
}

function one(q: unknown, name: string): string | undefined {
  if (q === undefined) return undefined;
  if (Array.isArray(q)) q = q[q.length - 1];
  if (typeof q !== "string") throw badRequest(`${name} must be a single value`);
  return q;
}

function parseDate(v: string, name: string): Date {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw badRequest(`${name} must be a date and time`);
  return d;
}

function parseInt0(v: string | undefined, name: string, def: number, max: number): number {
  if (v === undefined || v === "") return def;
  if (!/^\d+$/.test(v)) throw badRequest(`${name} must be a whole number of at least 0`);
  return Math.min(Number(v), max);
}

export function workOrdersRouter(db: Db): Router {
  const r = Router();

  const select = () => db.select({ ...getColumns(), commentCount }).from(workOrders);

  async function find(id: string): Promise<Row> {
    const [row] = await select().where(eq(workOrders.id, id));
    if (!row) throw notFound(`Work order ${id} not found`);
    return row;
  }

  async function checkLocation(id: string) {
    const [l] = await db.select({ id: locations.id }).from(locations).where(eq(locations.id, id));
    if (!l) throw badRequest(`Unknown location: ${id}`);
  }

  async function checkPhoto(id: string) {
    const [f] = await db.select({ id: files.id, mimeType: files.mimeType }).from(files).where(eq(files.id, id));
    if (!f) throw badRequest(`Unknown photo: ${id}`);
    if (!f.mimeType.startsWith("image/")) throw badRequest("The photo must be an image");
  }

  r.get("/", async (req, res) => {
    const q = req.query as Record<string, unknown>;
    const conds: SQL[] = [];
    const text = one(q.q, "q")?.trim();
    if (text) {
      for (const word of text.split(/\s+/)) {
        const pat = `%${word.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
        conds.push(or(ilike(workOrders.title, pat), ilike(workOrders.details, pat))!);
      }
    }
    const status = one(q.status, "status");
    if (status) {
      const list = status.split(",").map((s) => s.trim()).filter(Boolean);
      for (const s of list) if (!(STATUSES as readonly string[]).includes(s)) throw badRequest(`Unknown status: ${s}`);
      if (list.length) conds.push(or(...list.map((s) => eq(workOrders.status, s)))!);
    }
    const priority = one(q.priority, "priority");
    if (priority) {
      const list = priority.split(",").map((s) => s.trim()).filter(Boolean);
      for (const p of list) if (!(PRIORITIES as readonly string[]).includes(p)) throw badRequest(`Unknown priority: ${p}`);
      if (list.length) conds.push(or(...list.map((p) => eq(workOrders.priority, p)))!);
    }
    const locationId = one(q.locationId, "locationId");
    if (locationId) conds.push(eq(workOrders.locationId, locationId));
    const assigneeId = one(q.assigneeId, "assigneeId");
    if (assigneeId) {
      if (assigneeId === "me") {
        const c = caller(req);
        if (!c.userId) throw unauthorized("Sign in to list your own work orders");
        conds.push(eq(workOrders.assigneeId, c.userId));
      } else {
        conds.push(eq(workOrders.assigneeId, assigneeId));
      }
    }
    const gteV = one(q["dueBy.gte"], "dueBy.gte");
    if (gteV) conds.push(gte(workOrders.dueBy, parseDate(gteV, "dueBy.gte")));
    const ltV = one(q["dueBy.lt"], "dueBy.lt");
    if (ltV) conds.push(lt(workOrders.dueBy, parseDate(ltV, "dueBy.lt")));
    const limitRaw = one(q.limit, "limit");
    const limit = parseInt0(limitRaw, "limit", 25, 1000);
    if (limitRaw !== undefined && limitRaw !== "" && limit < 1) throw badRequest("limit must be at least 1");
    const offset = parseInt0(one(q.offset, "offset"), "offset", 0, Number.MAX_SAFE_INTEGER);

    const where = conds.length ? and(...conds) : undefined;
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(workOrders).where(where);
    const rows = await select().where(where).orderBy(asc(workOrders.dueBy), asc(workOrders.seq)).limit(limit).offset(offset);
    res.json({ items: rows.map(toWorkOrder), total: Number(n) });
  });

  r.post("/", async (req, res) => {
    const user = requireUser(req);
    const body = parseBody(workOrderCreateSchema, req.body);
    await checkLocation(body.locationId);
    if (body.photo) await checkPhoto(body.photo);
    const priority: Priority = body.priority ?? "normal";
    const now = new Date();
    const id = randomUUID();
    await db.insert(workOrders).values({
      id,
      locationId: body.locationId,
      title: body.title,
      details: body.details ? body.details : null,
      priority,
      photo: body.photo ? body.photo : null,
      status: "reported",
      reportedBy: user.userId,
      assigneeId: null,
      createdAt: now,
      dueBy: new Date(now.getTime() + DUE_MS[priority]),
      closedAt: null,
    });
    res.status(201).json(toWorkOrder(await find(id)));
  });

  r.get("/:id", async (req, res) => {
    res.json(toWorkOrder(await find(req.params.id)));
  });

  r.get("/:id/comments", async (req, res) => {
    await find(req.params.id);
    const rows = await db
      .select()
      .from(comments)
      .where(eq(comments.workOrderId, req.params.id))
      .orderBy(asc(comments.createdAt), asc(comments.id));
    res.json(rows.map(toComment));
  });

  r.patch("/:id", async (req, res) => {
    const user = requireUser(req);
    const wo = await find(req.params.id);
    const body = parseBody(workOrderUpdateSchema, req.body);
    const isSupervisor = user.role === "supervisor";
    const isReporter = wo.reportedBy === user.userId;

    const priorityChanges = body.priority !== undefined && body.priority !== wo.priority;
    const contentKeys = (["title", "details", "locationId", "photo"] as const).filter((k) => body[k] !== undefined);

    if (priorityChanges && !isSupervisor) throw forbidden("Only a supervisor may change how urgent a work order is");
    if (contentKeys.length && !isSupervisor && !isReporter) {
      throw forbidden("Only whoever reported it or a supervisor may change this work order");
    }
    if (wo.status === "done" || wo.status === "cancelled") throw conflict(`This work order is ${wo.status} and can no longer change`);
    if (contentKeys.length && !EDITABLE_STATUSES.includes(wo.status as Status)) {
      throw conflict("Work has started: the title, details, location and photo can no longer change");
    }
    if (body.locationId !== undefined) await checkLocation(body.locationId);
    if (body.photo) await checkPhoto(body.photo);

    const patch: Partial<typeof workOrders.$inferInsert> = {};
    if (body.title !== undefined) patch.title = body.title;
    if (body.details !== undefined) patch.details = body.details ? body.details : null;
    if (body.locationId !== undefined) patch.locationId = body.locationId;
    if (body.photo !== undefined) patch.photo = body.photo ? body.photo : null;
    if (priorityChanges) {
      const p = body.priority as Priority;
      patch.priority = p;
      patch.dueBy = new Date(wo.createdAt.getTime() + DUE_MS[p]);
    }
    if (Object.keys(patch).length) await db.update(workOrders).set(patch).where(eq(workOrders.id, wo.id));
    res.json(toWorkOrder(await find(wo.id)));
  });

  r.delete("/:id", async (req, res) => {
    requireSupervisor(req, "delete a work order");
    const wo = await find(req.params.id);
    await db.delete(comments).where(eq(comments.workOrderId, wo.id));
    await db.delete(workOrders).where(eq(workOrders.id, wo.id));
    res.status(204).end();
  });

  for (const move of MOVES) {
    r.post(`/:id/${move}`, async (req, res) => {
      const wo = await applyMove(req, move);
      res.json(toWorkOrder(wo));
    });
  }

  async function applyMove(req: Request, move: Move): Promise<Row> {
    const user = requireUser(req);
    const id = String(req.params.id);
    const wo = await find(id);
    const status = wo.status as Status;
    const allowedHere = MOVES_FROM[status].includes(move);

    if (move === "take") {
      if (user.role !== "technician") throw forbidden("Only a technician may take a work order");
    } else if (move === "cancel") {
      const isSupervisor = user.role === "supervisor";
      const isReporter = wo.reportedBy === user.userId;
      if (!isSupervisor && !isReporter) throw forbidden("Only a supervisor or whoever reported it may cancel a work order");
      if (allowedHere && !isSupervisor && status !== "reported") {
        throw conflict("Someone has taken this work order: only a supervisor may cancel it now");
      }
    } else {
      if (wo.assigneeId && wo.assigneeId !== user.userId) {
        throw forbidden(`Only ${wo.assigneeId}, who has this work order, may ${move} it`);
      }
    }
    if (!allowedHere) {
      throw conflict(`A work order that is ${status} cannot ${move === "take" ? "be taken" : move === "finish" ? "be finished" : move}`);
    }

    const patch: Partial<typeof workOrders.$inferInsert> = { status: MOVE_TARGET[move] };
    if (move === "take") patch.assigneeId = user.userId;
    if (move === "release") patch.assigneeId = null;
    if (move === "finish") patch.closedAt = new Date();
    // Guard against a concurrent move: only apply if the status is unchanged.
    const updated = await db
      .update(workOrders)
      .set(patch)
      .where(and(eq(workOrders.id, id), eq(workOrders.status, status)))
      .returning({ id: workOrders.id });
    if (!updated.length) throw conflict("This work order changed meanwhile; try again");
    return find(id);
  }

  return r;
}

function getColumns() {
  return {
    id: workOrders.id,
    seq: workOrders.seq,
    locationId: workOrders.locationId,
    title: workOrders.title,
    details: workOrders.details,
    priority: workOrders.priority,
    photo: workOrders.photo,
    status: workOrders.status,
    reportedBy: workOrders.reportedBy,
    assigneeId: workOrders.assigneeId,
    createdAt: workOrders.createdAt,
    dueBy: workOrders.dueBy,
    closedAt: workOrders.closedAt,
  };
}
