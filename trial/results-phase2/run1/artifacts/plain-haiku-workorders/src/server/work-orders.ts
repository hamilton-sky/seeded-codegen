import { randomUUID } from "node:crypto";
import express from "express";
import { and, asc, count, eq, gte, ilike, inArray, lt, or, sql, getTableColumns, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { comments, files, locations, workOrders } from "../db/schema.ts";
import type { Row } from "./work-order-view.ts";
import { commentInput } from "../shared/comments.ts";
import {
  dueHours,
  moves,
  workOrderCreate,
  workOrderPatch,
  workOrderQuery,
  type Move,
  type Priority,
  type Status,
} from "../shared/work-orders.ts";
import { HttpError, exclusive, iso, parse, requireCaller, requireRole, type Caller } from "./http.ts";

const CLOSED: Status[] = ["done", "cancelled"];
/** Structural edits (title, details, location, photo) are allowed until work starts. */
const EDITABLE: Status[] = ["reported", "assigned"];

const commentCount = sql<number>`(select count(*)::int from comments c where c.work_order_id = work_orders.id)`;

function dueFor(priority: Priority, reportedAt: Date): Date {
  return new Date(reportedAt.getTime() + dueHours[priority] * 3600_000);
}

function escapeLike(word: string): string {
  return word.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function isMove(value: string): value is Move {
  return (moves as readonly string[]).includes(value);
}

export function workOrdersRouter(db: Db) {
  const router = express.Router();

  function view(row: Row) {
    return {
      id: row.id,
      number: row.number,
      locationId: row.locationId,
      title: row.title,
      details: row.details,
      priority: row.priority,
      photo: row.photo,
      status: row.status,
      reportedBy: row.reportedBy,
      assigneeId: row.assigneeId,
      createdAt: iso(row.createdAt),
      dueBy: iso(row.dueBy),
      closedAt: iso(row.closedAt),
      commentCount: Number(row.commentCount),
    };
  }

  function selectWithCounts() {
    return db.select({ ...getTableColumns(workOrders), commentCount }).from(workOrders);
  }

  async function findRow(id: string): Promise<Row> {
    const [row] = await selectWithCounts().where(eq(workOrders.id, id));
    if (!row) throw new HttpError(404, "Unknown work order");
    return row;
  }

  async function assertLocation(id: string): Promise<void> {
    const [row] = await db.select({ id: locations.id }).from(locations).where(eq(locations.id, id));
    if (!row) throw new HttpError(400, "Unknown location");
  }

  async function assertPhoto(id: string): Promise<void> {
    const [row] = await db.select({ id: files.id, contentType: files.contentType }).from(files).where(eq(files.id, id));
    if (!row) throw new HttpError(400, "Unknown photo");
    if (!row.contentType.startsWith("image/")) throw new HttpError(400, "The photo must be an image");
  }

  router.get("/", async (req, res) => {
    const q = parse(workOrderQuery, req.query);
    const conds: (SQL | undefined)[] = [];
    const words = (q.q ?? "").split(/\s+/).filter(Boolean).slice(0, 10);
    for (const word of words) {
      const pattern = `%${escapeLike(word)}%`;
      conds.push(or(ilike(workOrders.title, pattern), ilike(workOrders.details, pattern)));
    }
    if (q.status) conds.push(eq(workOrders.status, q.status));
    if (q.priority) conds.push(eq(workOrders.priority, q.priority));
    if (q.locationId) conds.push(eq(workOrders.locationId, q.locationId));
    if (q.assigneeId === "me") conds.push(eq(workOrders.assigneeId, requireCaller(req).id));
    else if (q.assigneeId) conds.push(eq(workOrders.assigneeId, q.assigneeId));
    if (q["dueBy.gte"]) conds.push(gte(workOrders.dueBy, new Date(q["dueBy.gte"])));
    if (q["dueBy.lt"]) conds.push(lt(workOrders.dueBy, new Date(q["dueBy.lt"])));
    const where = and(...conds);

    const [{ total }] = await db.select({ total: count() }).from(workOrders).where(where);
    const rows = await selectWithCounts()
      .where(where)
      .orderBy(asc(workOrders.dueBy), asc(workOrders.number))
      .limit(q.limit)
      .offset(q.offset);
    res.json({ items: rows.map(view), total });
  });

  async function loadView(id: string) {
    return view(await findRow(id));
  }

  router.post("/", async (req, res) => {
    const c = requireCaller(req);
    const input = parse(workOrderCreate, req.body);
    const id = await exclusive(async () => {
      await assertLocation(input.locationId);
      if (input.photo) await assertPhoto(input.photo);
      const now = new Date();
      const priority: Priority = input.priority ?? "normal";
      const [created] = await db
        .insert(workOrders)
        .values({
          id: randomUUID(),
          number: sql`'WO-' || lpad(nextval('work_order_number_seq')::text, 5, '0')`,
          locationId: input.locationId,
          title: input.title,
          details: input.details ?? null,
          priority,
          photo: input.photo ?? null,
          status: "reported",
          reportedBy: c.id,
          assigneeId: null,
          createdAt: now,
          dueBy: dueFor(priority, now),
          closedAt: null,
        })
        .returning({ id: workOrders.id });
      return created!.id;
    });
    res.status(201).json(await loadView(id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await loadView(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    const c = requireCaller(req);
    const id = req.params.id;
    const input = parse(workOrderPatch, req.body);
    await exclusive(async () => {
      const row = await findRow(id);
      if (CLOSED.includes(row.status as Status)) throw new HttpError(409, "This work order is already closed");
      const changesPriority = input.priority !== undefined;
      const changesDetails = input.title !== undefined || input.details !== undefined
        || input.locationId !== undefined || input.photo !== undefined;
      if (changesPriority && c.role !== "supervisor") throw new HttpError(403, "Only a supervisor may change the priority");
      if (changesDetails && c.role !== "supervisor" && c.id !== row.reportedBy) {
        throw new HttpError(403, "Only the person who reported it or a supervisor may change it");
      }
      if (changesDetails && !EDITABLE.includes(row.status as Status)) {
        throw new HttpError(409, "Work has started on this work order, so it can no longer change");
      }
      if (input.locationId !== undefined) await assertLocation(input.locationId);
      if (input.photo) await assertPhoto(input.photo);

      const set: Partial<typeof workOrders.$inferInsert> = {};
      if (input.title !== undefined) set.title = input.title;
      if (input.details !== undefined) set.details = input.details ?? null;
      if (input.locationId !== undefined) set.locationId = input.locationId;
      if (input.photo !== undefined) set.photo = input.photo ?? null;
      if (input.priority !== undefined) {
        set.priority = input.priority;
        set.dueBy = dueFor(input.priority, row.createdAt);
      }
      if (Object.keys(set).length > 0) await db.update(workOrders).set(set).where(eq(workOrders.id, id));
    });
    res.json(await loadView(id));
  });

  router.delete("/:id", async (req, res) => {
    const c = requireCaller(req);
    requireRole(c, "supervisor");
    const id = req.params.id;
    await exclusive(async () => {
      await findRow(id);
      await db.delete(comments).where(eq(comments.workOrderId, id));
      await db.delete(workOrders).where(eq(workOrders.id, id));
    });
    res.status(204).end();
  });

  router.get("/:id/comments", async (req, res) => {
    const id = req.params.id;
    await findRow(id);
    const rows = await db
      .select()
      .from(comments)
      .where(eq(comments.workOrderId, id))
      .orderBy(asc(comments.createdAt));
    res.json(rows.map(commentView));
  });

  router.post("/:id/:move", async (req, res) => {
    const move = req.params.move;
    if (!isMove(move)) throw new HttpError(404, "Unknown route");
    const c = requireCaller(req);
    const id = req.params.id;
    await exclusive(async () => {
      const row = await findRow(id);
      const status = row.status as Status;
      if (CLOSED.includes(status)) throw new HttpError(409, "This work order is already closed");
      const set = transition(move, c, row, status);
      await db.update(workOrders).set(set).where(eq(workOrders.id, id));
    });
    res.json(await loadView(id));
  });

  return router;
}

function commentView(row: typeof comments.$inferSelect) {
  return {
    id: row.id,
    workOrderId: row.workOrderId,
    body: row.body,
    authorId: row.authorId,
    createdAt: iso(row.createdAt),
  };
}

/** The rules of each move: who may make it, and from which status. Throws when refused. */
function transition(
  move: Move,
  c: Caller,
  row: Row,
  status: Status,
): Partial<typeof workOrders.$inferInsert> {
  const mine = row.assigneeId === c.id;
  const needMine = () => {
    if (!mine) throw new HttpError(403, "Only the technician who has this work order may do that");
  };
  const needStatus = (...allowed: Status[]) => {
    if (!allowed.includes(status)) throw new HttpError(409, `Cannot ${move} a work order that is ${status}`);
  };
  switch (move) {
    case "take":
      requireRole(c, "technician");
      needStatus("reported");
      return { status: "assigned", assigneeId: c.id };
    case "release":
      needMine();
      needStatus("assigned");
      return { status: "reported", assigneeId: null };
    case "start":
      needMine();
      needStatus("assigned");
      return { status: "in-progress" };
    case "hold":
      needMine();
      needStatus("in-progress");
      return { status: "on-hold" };
    case "resume":
      needMine();
      needStatus("on-hold");
      return { status: "in-progress" };
    case "finish":
      needMine();
      needStatus("in-progress");
      return { status: "done", closedAt: new Date() };
    case "cancel": {
      const isReporterWhileUntaken = c.id === row.reportedBy && status === "reported";
      if (c.role !== "supervisor" && !isReporterWhileUntaken) {
        throw new HttpError(403, "Only a supervisor, or the reporter before anyone takes it, may cancel");
      }
      return { status: "cancelled" };
    }
  }
}
