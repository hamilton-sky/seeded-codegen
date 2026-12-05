import { Router, type Request } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, ilike, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { comments, files, locations, workOrders } from "../db/schema.ts";
import {
  dueFrom,
  EDITABLE_STATUSES,
  formatNumber,
  MOVES,
  PRIORITIES,
  STATUSES,
  workOrderCreateSchema,
  workOrderUpdateSchema,
  type Move,
  type Priority,
  type Status,
  type WorkOrder,
} from "../shared/workOrders.ts";
import { badRequest, conflict, forbidden, notFound, parseBody, requireCaller, requireSupervisor, unauthorized, caller } from "./http.ts";

type Row = typeof workOrders.$inferSelect & { commentCount: number };

export function serializeWorkOrder(r: Row): WorkOrder {
  return {
    id: r.id,
    number: formatNumber(r.seq),
    locationId: r.locationId,
    title: r.title,
    details: r.details ?? null,
    priority: r.priority as Priority,
    photo: r.photo ?? null,
    status: r.status as Status,
    reportedBy: r.reportedBy,
    assigneeId: r.assigneeId ?? null,
    createdAt: r.createdAt.toISOString(),
    dueBy: r.dueBy.toISOString(),
    closedAt: r.closedAt ? r.closedAt.toISOString() : null,
    commentCount: Number(r.commentCount),
  };
}

const TERMINAL: Status[] = ["done", "cancelled"];

function queryList(req: Request, name: string): string[] {
  const v = req.query[name];
  const raw = Array.isArray(v) ? v : v === undefined ? [] : [v];
  return raw
    .flatMap((x) => String(x).split(","))
    .map((s) => s.trim())
    .filter(Boolean);
}

function queryDate(req: Request, name: string): Date | undefined {
  const v = req.query[name];
  if (v === undefined || v === "") return undefined;
  const s = String(v);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw badRequest(`${name} must be a date and time`);
  return d;
}

function queryInt(req: Request, name: string, dflt: number, min: number, max: number): number {
  const v = req.query[name];
  if (v === undefined || v === "") return dflt;
  const s = String(v);
  if (!/^\d+$/.test(s)) throw badRequest(`${name} must be a whole number`);
  const n = Number(s);
  if (n < min || n > max) throw badRequest(`${name} must be between ${min} and ${max}`);
  return n;
}

export function workOrdersRouter(db: Db) {
  const r = Router();

  const commentCount = sql<number>`(select count(*)::int from "comments" c where c."work_order_id" = "work_orders"."id")`;

  function selectRows() {
    return db
      .select({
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
        commentCount,
      })
      .from(workOrders);
  }

  async function find(id: string): Promise<Row> {
    const [row] = await selectRows().where(eq(workOrders.id, id));
    if (!row) throw notFound(`Work order ${id} not found`);
    return row;
  }

  async function checkLocation(id: string) {
    const [row] = await db.select({ id: locations.id }).from(locations).where(eq(locations.id, id));
    if (!row) throw badRequest(`Unknown location ${id}`);
  }

  async function checkPhoto(id: string) {
    const [row] = await db.select({ id: files.id, mimeType: files.mimeType }).from(files).where(eq(files.id, id));
    if (!row) throw badRequest(`Unknown photo ${id}`);
    if (!row.mimeType.startsWith("image/")) throw badRequest("The photo must be an image");
  }

  r.get("/", async (req, res) => {
    const where: SQL[] = [];
    const statuses = queryList(req, "status");
    for (const s of statuses) if (!(STATUSES as readonly string[]).includes(s)) throw badRequest(`Unknown status ${s}`);
    if (statuses.length) where.push(inArray(workOrders.status, statuses));
    const priorities = queryList(req, "priority");
    for (const p of priorities) if (!(PRIORITIES as readonly string[]).includes(p)) throw badRequest(`Unknown priority ${p}`);
    if (priorities.length) where.push(inArray(workOrders.priority, priorities));
    const locs = queryList(req, "locationId");
    if (locs.length) where.push(inArray(workOrders.locationId, locs));
    const assignees = queryList(req, "assigneeId").map((a) => {
      if (a !== "me") return a;
      const c = caller(req);
      if (!c) throw unauthorized("Sign in to list your own work orders");
      return c.id;
    });
    if (assignees.length) where.push(inArray(workOrders.assigneeId, assignees));
    const gteDate = queryDate(req, "dueBy.gte");
    if (gteDate) where.push(gte(workOrders.dueBy, gteDate));
    const ltDate = queryDate(req, "dueBy.lt");
    if (ltDate) where.push(lt(workOrders.dueBy, ltDate));
    const q = req.query.q === undefined ? "" : String(req.query.q);
    for (const word of q.split(/\s+/).filter(Boolean)) {
      const pattern = `%${word.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
      where.push(or(ilike(workOrders.title, pattern), ilike(workOrders.details, pattern))!);
    }
    const limit = queryInt(req, "limit", 25, 1, 1000);
    const offset = queryInt(req, "offset", 0, 0, Number.MAX_SAFE_INTEGER);
    const cond = where.length ? and(...where) : undefined;
    const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(workOrders).where(cond);
    const rows = await selectRows()
      .where(cond)
      .orderBy(asc(workOrders.dueBy), asc(workOrders.seq))
      .limit(limit)
      .offset(offset);
    res.json({ items: rows.map(serializeWorkOrder), total: Number(count?.n ?? 0) });
  });

  r.get("/:id", async (req, res) => {
    res.json(serializeWorkOrder(await find(req.params.id)));
  });

  r.get("/:id/comments", async (req, res) => {
    await find(req.params.id);
    const rows = await db
      .select()
      .from(comments)
      .where(eq(comments.workOrderId, req.params.id))
      .orderBy(asc(comments.createdAt), asc(comments.id));
    res.json(
      rows.map((c) => ({
        id: c.id,
        workOrderId: c.workOrderId,
        body: c.body,
        authorId: c.authorId,
        createdAt: c.createdAt.toISOString(),
      })),
    );
  });

  r.post("/", async (req, res) => {
    const me = requireCaller(req);
    const body = parseBody(workOrderCreateSchema, req.body);
    await checkLocation(body.locationId);
    if (body.photo) await checkPhoto(body.photo);
    const id = randomUUID();
    const createdAt = new Date();
    await db.insert(workOrders).values({
      id,
      locationId: body.locationId,
      title: body.title,
      details: body.details ?? null,
      priority: body.priority,
      photo: body.photo ?? null,
      status: "reported",
      reportedBy: me.id,
      assigneeId: null,
      createdAt,
      dueBy: dueFrom(createdAt, body.priority),
      closedAt: null,
    });
    res.status(201).json(serializeWorkOrder(await find(id)));
  });

  r.patch("/:id", async (req, res) => {
    const me = requireCaller(req);
    const wo = await find(req.params.id);
    const body = parseBody(workOrderUpdateSchema, req.body);
    const isSupervisor = me.role === "supervisor";
    if (!isSupervisor && wo.reportedBy !== me.id) {
      throw forbidden("Only whoever reported this work order or a supervisor can change it");
    }
    const status = wo.status as Status;
    if (TERMINAL.includes(status)) throw conflict(`This work order is ${status} and can no longer change`);

    const set: Partial<typeof workOrders.$inferInsert> = {};
    const contentChange =
      body.title !== undefined || body.details !== undefined || body.locationId !== undefined || body.photo !== undefined;
    if (contentChange && !EDITABLE_STATUSES.includes(status)) {
      throw conflict("Work has started on this work order; its title, details, location and photo can no longer change");
    }
    if (body.priority !== undefined && body.priority !== wo.priority) {
      if (!isSupervisor) throw forbidden("Only a supervisor can change how urgent a work order is");
      set.priority = body.priority;
      set.dueBy = dueFrom(wo.createdAt, body.priority);
    }
    if (body.locationId !== undefined) {
      await checkLocation(body.locationId);
      set.locationId = body.locationId;
    }
    if (body.photo) await checkPhoto(body.photo);
    if (body.photo !== undefined) set.photo = body.photo ?? null;
    if (body.title !== undefined) set.title = body.title;
    if (body.details !== undefined) set.details = body.details ?? null;

    if (Object.keys(set).length) {
      const updated = await db
        .update(workOrders)
        .set(set)
        .where(and(eq(workOrders.id, wo.id), eq(workOrders.status, wo.status)))
        .returning({ id: workOrders.id });
      if (updated.length === 0) throw conflict("This work order changed meanwhile; try again");
    }
    res.json(serializeWorkOrder(await find(wo.id)));
  });

  r.delete("/:id", async (req, res) => {
    requireSupervisor(req, "delete a work order");
    await find(req.params.id);
    await db.delete(comments).where(eq(comments.workOrderId, req.params.id));
    await db.delete(workOrders).where(eq(workOrders.id, req.params.id));
    res.status(204).end();
  });

  const ASSIGNEE_MOVES: Partial<Record<Move, { from: Status[]; to: Status }>> = {
    release: { from: ["assigned"], to: "reported" },
    start: { from: ["assigned"], to: "in-progress" },
    hold: { from: ["in-progress"], to: "on-hold" },
    resume: { from: ["on-hold"], to: "in-progress" },
    finish: { from: ["in-progress"], to: "done" },
  };

  for (const move of MOVES) {
    r.post(`/:id/${move}`, async (req, res) => {
      const me = requireCaller(req);
      const wo = await find(req.params.id);
      const status = wo.status as Status;
      let set: Partial<typeof workOrders.$inferInsert>;

      if (move === "take") {
        if (me.role !== "technician") throw forbidden("Only a technician can take a work order");
        if (status !== "reported") throw conflict(`A work order that is ${status} cannot be taken`);
        set = { status: "assigned", assigneeId: me.id };
      } else if (move === "cancel") {
        if (TERMINAL.includes(status)) throw conflict(`This work order is already ${status}`);
        if (me.role !== "supervisor") {
          if (wo.reportedBy !== me.id) throw forbidden("Only a supervisor or whoever reported it can cancel a work order");
          if (status !== "reported") throw conflict("Someone has taken this work order; only a supervisor can cancel it now");
        }
        set = { status: "cancelled" };
      } else {
        const rule = ASSIGNEE_MOVES[move]!;
        if (TERMINAL.includes(status)) throw conflict(`This work order is ${status}; nothing more happens to it`);
        if (wo.assigneeId && wo.assigneeId !== me.id) {
          throw forbidden("Only the technician who took this work order can do that");
        }
        if (!rule.from.includes(status)) throw conflict(`Cannot ${move} a work order that is ${status}`);
        set = { status: rule.to };
        if (move === "release") set.assigneeId = null;
        if (move === "finish") set.closedAt = new Date();
      }

      const updated = await db
        .update(workOrders)
        .set(set)
        .where(and(eq(workOrders.id, wo.id), eq(workOrders.status, wo.status)))
        .returning({ id: workOrders.id });
      if (updated.length === 0) throw conflict("This work order changed meanwhile; try again");
      res.json(serializeWorkOrder(await find(wo.id)));
    });
  }

  return r;
}
