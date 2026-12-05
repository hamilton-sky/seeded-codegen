import { Router } from "express";
import { and, asc, eq, getTableColumns, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { comments } from "../db/comments.ts";
import { files } from "../db/files.ts";
import { locations } from "../db/locations.ts";
import { workOrders } from "../db/work-orders.ts";
import { workOrderInput, workOrderPatch, workOrderQuery } from "../shared/work-orders.ts";
import {
  ASSIGNEE_MOVES,
  CLOSED_STATUSES,
  MOVE_FROM,
  MOVE_TO,
  MOVES,
  PRE_START_STATUSES,
  dueFor,
} from "../shared/constants.ts";
import { HttpError, callerOf, parseBody, requireRole, requireUser } from "./http.ts";

const PAGE_DEFAULT = 25;
const PAGE_MAX = 100;

// Number of comments on each work order.
const commentCount = sql<number>`(select count(*)::int from ${comments} where ${comments.workOrderId} = ${workOrders.id})`;
const columns = { ...getTableColumns(workOrders), commentCount };

function same(a: string | null | undefined, b: string | null | undefined): boolean {
  return (a ?? "") === (b ?? "");
}

async function load(db: Db, id: string) {
  const [row] = await db.select(columns).from(workOrders).where(eq(workOrders.id, id));
  if (!row) throw new HttpError(404, "Work order not found");
  return row;
}

async function assertLocation(db: Db, id: string) {
  const [row] = await db.select({ id: locations.id }).from(locations).where(eq(locations.id, id));
  if (!row) throw new HttpError(400, "Unknown location");
}

async function assertPhoto(db: Db, id: string) {
  const [row] = await db.select({ id: files.id }).from(files).where(eq(files.id, id));
  if (!row) throw new HttpError(400, "Unknown photo");
}

export function workOrdersRouter(db: Db): Router {
  const router = Router();

  // Search, filter, sort by due time and page through work orders.
  router.get("/", async (req, res) => {
    const query = parseBody(workOrderQuery, req.query);
    const limit = query.limit === undefined ? PAGE_DEFAULT : Number(query.limit);
    const offset = query.offset === undefined ? 0 : Number(query.offset);
    if (limit < 1 || limit > PAGE_MAX) throw new HttpError(400, `limit must be from 1 to ${PAGE_MAX}`);

    const conditions: SQL[] = [];
    for (const word of (query.q ?? "").split(/\s+/).filter(Boolean)) {
      const pattern = `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      conditions.push(
        sql`(${workOrders.title} ilike ${pattern} or ${workOrders.details} ilike ${pattern})`,
      );
    }
    if (query.status) conditions.push(eq(workOrders.status, query.status));
    if (query.priority) conditions.push(eq(workOrders.priority, query.priority));
    if (query.locationId) conditions.push(eq(workOrders.locationId, query.locationId));
    if (query.assigneeId) {
      const who = query.assigneeId === "me" ? requireUser(req) : query.assigneeId;
      conditions.push(eq(workOrders.assigneeId, who));
    }
    if (query["dueBy.gte"]) conditions.push(gte(workOrders.dueBy, query["dueBy.gte"]));
    if (query["dueBy.lt"]) conditions.push(lt(workOrders.dueBy, query["dueBy.lt"]));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(workOrders)
      .where(where);
    const items = await db
      .select(columns)
      .from(workOrders)
      .where(where)
      .orderBy(asc(workOrders.dueBy), asc(workOrders.number))
      .limit(limit)
      .offset(offset);
    res.json({ items, total });
  });

  // Anyone signed in may report a broken thing.
  router.post("/", async (req, res) => {
    const reporter = requireUser(req);
    const input = parseBody(workOrderInput, req.body);
    await assertLocation(db, input.locationId);
    if (input.photo) await assertPhoto(db, input.photo);
    const priority = input.priority ?? "normal";
    const createdAt = new Date().toISOString();
    const [created] = await db
      .insert(workOrders)
      .values({
        id: randomUUID(),
        number: sql`'WO-' || lpad(nextval('work_order_number')::text, 5, '0')`,
        locationId: input.locationId,
        title: input.title,
        details: input.details || null,
        priority,
        photo: input.photo ?? null,
        status: "reported",
        reportedBy: reporter,
        assigneeId: null,
        createdAt,
        dueBy: dueFor(createdAt, priority),
        closedAt: null,
      })
      .returning({ id: workOrders.id });
    res.status(201).json(await load(db, created.id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await load(db, req.params.id));
  });

  // The reporter or a supervisor may edit; only until work has started. Only a supervisor
  // may change urgency, and that moves the due time.
  router.patch("/:id", async (req, res) => {
    const caller = requireUser(req);
    const input = parseBody(workOrderPatch, req.body);
    const wo = await load(db, req.params.id);
    const supervisor = callerOf(req).role === "supervisor";
    if (!supervisor && wo.reportedBy !== caller) {
      throw new HttpError(403, "Only the reporter or a supervisor may change this work order");
    }
    const priorityChanged = !!input.priority && input.priority !== wo.priority;
    if (priorityChanged && !supervisor) {
      throw new HttpError(403, "Only a supervisor may change how urgent a work order is");
    }
    if (CLOSED_STATUSES.includes(wo.status)) {
      throw new HttpError(409, "A done or cancelled work order can no longer be changed");
    }
    const contentChanged =
      (input.title !== undefined && input.title !== wo.title) ||
      (input.details !== undefined && !same(input.details, wo.details)) ||
      (input.locationId !== undefined && input.locationId !== wo.locationId) ||
      (input.photo !== undefined && !same(input.photo, wo.photo));
    if (contentChanged && !PRE_START_STATUSES.includes(wo.status)) {
      throw new HttpError(409, "Work has started, so this work order can no longer be changed");
    }
    if (input.locationId !== undefined) await assertLocation(db, input.locationId);
    if (input.photo) await assertPhoto(db, input.photo);

    const set: Partial<typeof workOrders.$inferInsert> = {};
    if (input.title !== undefined) set.title = input.title;
    if (input.details !== undefined) set.details = input.details || null;
    if (input.locationId !== undefined) set.locationId = input.locationId;
    if (input.photo !== undefined) set.photo = input.photo || null;
    if (input.priority) {
      set.priority = input.priority;
      set.dueBy = dueFor(wo.createdAt, input.priority);
    }
    if (Object.keys(set).length > 0) {
      await db.update(workOrders).set(set).where(eq(workOrders.id, wo.id));
    }
    res.json(await load(db, wo.id));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, "supervisor");
    await load(db, req.params.id);
    await db.delete(workOrders).where(eq(workOrders.id, req.params.id));
    res.status(204).end();
  });

  router.get("/:id/comments", async (req, res) => {
    await load(db, req.params.id);
    res.json(
      await db
        .select()
        .from(comments)
        .where(eq(comments.workOrderId, req.params.id))
        .orderBy(asc(comments.createdAt)),
    );
  });

  // The moves: /take, /release, /start, /hold, /resume, /finish and /cancel.
  for (const move of MOVES) {
    router.post(`/:id/${move}`, async (req, res) => {
      const caller = requireUser(req);
      const role = callerOf(req).role;
      const wo = await load(db, req.params.id);

      if (move === "take" && role !== "technician") {
        throw new HttpError(403, "Only a technician may take a work order");
      }
      if (move === "cancel") {
        const allowed = role === "supervisor" || (wo.reportedBy === caller && wo.status === "reported");
        if (!allowed) throw new HttpError(403, "You may not cancel this work order");
      } else if (ASSIGNEE_MOVES.includes(move) && wo.assigneeId !== caller) {
        throw new HttpError(403, "Only the technician who has this work order may do this");
      }
      if (!MOVE_FROM[move].includes(wo.status)) {
        throw new HttpError(409, `Cannot ${move} a work order that is ${wo.status}`);
      }

      const set: Partial<typeof workOrders.$inferInsert> = { status: MOVE_TO[move] };
      if (move === "take") set.assigneeId = caller;
      if (move === "release") set.assigneeId = null;
      if (move === "finish") set.closedAt = new Date().toISOString();

      // Checked again in the UPDATE itself, so two requests cannot both win.
      const conditions: SQL[] = [eq(workOrders.id, wo.id), inArray(workOrders.status, [...MOVE_FROM[move]])];
      if (move === "take") conditions.push(isNull(workOrders.assigneeId));
      if (ASSIGNEE_MOVES.includes(move)) conditions.push(eq(workOrders.assigneeId, caller));
      const updated = await db
        .update(workOrders)
        .set(set)
        .where(and(...conditions))
        .returning({ id: workOrders.id });
      if (updated.length === 0) {
        throw new HttpError(409, "This work order changed while you were acting on it; reload and try again");
      }
      res.json(await load(db, wo.id));
    });
  }

  return router;
}
