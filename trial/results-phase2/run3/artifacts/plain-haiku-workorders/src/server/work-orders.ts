import { Router } from 'express';
import { and, asc, count, eq, gte, ilike, lt, or, sql, type SQL } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { Db } from '../db/client.ts';
import { comments, files, locations, workOrders } from '../db/schema.ts';
import { workOrderCreate, workOrderPatch, workOrderQuery } from '../shared/work-orders.ts';
import { dueFor, isOpen, MOVES, type Move, type Priority, type Status, type WorkOrderRow, type CommentRow } from '../shared/types.ts';
import { callerOf, HttpError, parseWith, requireCaller, requireSupervisor, type Caller } from './http.ts';
import { planMove } from './work-order-rules.ts';

const commentCountSql = sql<number>`(select count(*)::int from ${comments} c where c.work_order_id = ${workOrders.id})`;

type WorkOrderDbRow = typeof workOrders.$inferSelect;

function toRow(wo: WorkOrderDbRow, commentCount: number): WorkOrderRow {
  return {
    id: wo.id,
    number: wo.number,
    locationId: wo.locationId,
    title: wo.title,
    details: wo.details ?? null,
    priority: wo.priority as Priority,
    photo: wo.photo ?? null,
    status: wo.status as Status,
    reportedBy: wo.reportedBy,
    assigneeId: wo.assigneeId ?? null,
    createdAt: wo.createdAt.toISOString(),
    dueBy: wo.dueBy.toISOString(),
    closedAt: wo.closedAt ? wo.closedAt.toISOString() : null,
    commentCount,
  };
}

function selectWorkOrders(db: Db) {
  return db.select({ wo: workOrders, commentCount: commentCountSql }).from(workOrders);
}

async function findWorkOrder(db: Db, id: string): Promise<WorkOrderRow | undefined> {
  const [found] = await selectWorkOrders(db).where(eq(workOrders.id, id));
  return found ? toRow(found.wo, found.commentCount) : undefined;
}

async function assertLocation(db: Db, id: string): Promise<void> {
  const [row] = await db.select({ id: locations.id }).from(locations).where(eq(locations.id, id));
  if (!row) throw new HttpError(400, 'unknown location');
}

async function assertImage(db: Db, id: string): Promise<void> {
  const [row] = await db.select({ mimeType: files.mimeType }).from(files).where(eq(files.id, id));
  if (!row) throw new HttpError(400, 'unknown photo');
  if (!row.mimeType.startsWith('image/')) throw new HttpError(400, 'the photo must be an image');
}

function conditionsFor(query: z.output<typeof workOrderQuery>, caller: Caller | null): SQL[] {
  const conds: SQL[] = [];
  const words = (query.q ?? '').split(/\s+/).filter(Boolean).slice(0, 10);
  for (const word of words) {
    const pattern = `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const match = or(ilike(workOrders.title, pattern), ilike(workOrders.details, pattern));
    if (match) conds.push(match);
  }
  if (query.status) conds.push(eq(workOrders.status, query.status));
  if (query.priority) conds.push(eq(workOrders.priority, query.priority));
  if (query.locationId) conds.push(eq(workOrders.locationId, query.locationId));
  if (query.assigneeId) {
    let who = query.assigneeId;
    if (who === 'me') {
      if (!caller) throw new HttpError(401, 'sign in first to ask for your own work orders');
      who = caller.id;
    }
    conds.push(eq(workOrders.assigneeId, who));
  }
  if (query['dueBy.gte']) conds.push(gte(workOrders.dueBy, new Date(query['dueBy.gte'])));
  if (query['dueBy.lt']) conds.push(lt(workOrders.dueBy, new Date(query['dueBy.lt'])));
  return conds;
}

function isMove(value: string): value is Move {
  return (MOVES as readonly string[]).includes(value);
}

export function workOrdersRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const caller = callerOf(req);
    const query = parseWith(workOrderQuery, req.query);
    const conds = conditionsFor(query, caller);
    const where = conds.length > 0 ? and(...conds) : undefined;
    const [{ total }] = await db.select({ total: count() }).from(workOrders).where(where);
    const rows = await selectWorkOrders(db)
      .where(where)
      .orderBy(asc(workOrders.dueBy), asc(workOrders.number))
      .limit(query.limit)
      .offset(query.offset);
    res.json({ items: rows.map((r) => toRow(r.wo, r.commentCount)), total });
  });

  router.post('/', async (req, res) => {
    const caller = requireCaller(req);
    const body = parseWith(workOrderCreate, req.body);
    await assertLocation(db, body.locationId);
    if (body.photo) await assertImage(db, body.photo);
    const now = new Date();
    const priority: Priority = body.priority ?? 'normal';
    const id = randomUUID();
    await db.insert(workOrders).values({
      id,
      number: sql`'WO-' || lpad(nextval('work_order_number_seq')::text, 5, '0')`,
      locationId: body.locationId,
      title: body.title,
      details: body.details ? body.details : null,
      priority,
      photo: body.photo ?? null,
      status: 'reported',
      reportedBy: caller.id,
      assigneeId: null,
      createdAt: now,
      dueBy: dueFor(priority, now),
      closedAt: null,
    });
    res.status(201).json(await findWorkOrder(db, id));
  });

  router.get('/:id', async (req, res) => {
    const row = await findWorkOrder(db, req.params.id);
    if (!row) throw new HttpError(404, 'work order not found');
    res.json(row);
  });

  router.patch('/:id', async (req, res) => {
    const caller = requireCaller(req);
    const id = req.params.id;
    const wo = await findWorkOrder(db, id);
    if (!wo) throw new HttpError(404, 'work order not found');
    const body = parseWith(workOrderPatch, req.body);

    const supervisor = caller.role === 'supervisor';
    if (!supervisor && caller.id !== wo.reportedBy) {
      throw new HttpError(403, 'only the reporter or a supervisor may change this work order');
    }
    const changingPriority = body.priority !== undefined && body.priority !== wo.priority;
    if (changingPriority && !supervisor) throw new HttpError(403, 'only a supervisor may change how urgent a work order is');
    if (!isOpen(wo.status)) throw new HttpError(409, `the work order is already ${wo.status}`);

    const changingContent =
      body.title !== undefined || body.details !== undefined || body.locationId !== undefined || body.photo !== undefined;
    if (changingContent && wo.status !== 'reported' && wo.status !== 'assigned') {
      throw new HttpError(409, 'work has started, so the title, details, location and photo can no longer change');
    }

    if (body.locationId !== undefined) await assertLocation(db, body.locationId);
    if (body.photo) await assertImage(db, body.photo);

    const set: Partial<typeof workOrders.$inferInsert> = {};
    if (body.title !== undefined) set.title = body.title;
    if (body.details !== undefined) set.details = body.details || null;
    if (body.locationId !== undefined) set.locationId = body.locationId;
    if (body.photo !== undefined) set.photo = body.photo ?? null;
    if (body.priority !== undefined && body.priority !== wo.priority) {
      set.priority = body.priority;
      set.dueBy = dueFor(body.priority, new Date(wo.createdAt));
    }
    if (Object.keys(set).length > 0) await db.update(workOrders).set(set).where(eq(workOrders.id, id));
    res.json(await findWorkOrder(db, id));
  });

  router.delete('/:id', async (req, res) => {
    const caller = requireCaller(req);
    requireSupervisor(caller);
    const id = req.params.id;
    if (!(await findWorkOrder(db, id))) throw new HttpError(404, 'work order not found');
    await db.delete(workOrders).where(eq(workOrders.id, id));
    res.status(204).end();
  });

  router.get('/:id/comments', async (req, res) => {
    const id = req.params.id;
    if (!(await findWorkOrder(db, id))) throw new HttpError(404, 'work order not found');
    const rows = await db.select().from(comments).where(eq(comments.workOrderId, id)).orderBy(asc(comments.createdAt));
    const items: CommentRow[] = rows.map((c) => ({
      id: c.id,
      workOrderId: c.workOrderId,
      body: c.body,
      authorId: c.authorId,
      createdAt: c.createdAt.toISOString(),
    }));
    res.json({ items, total: items.length });
  });

  router.post('/:id/:move', async (req, res) => {
    const move = req.params.move;
    if (!isMove(move)) throw new HttpError(404, `no such move: ${move}`);
    const caller = requireCaller(req);
    const id = req.params.id;
    const wo = await findWorkOrder(db, id);
    if (!wo) throw new HttpError(404, 'work order not found');
    const plan = planMove(wo, caller, move, new Date());
    await db.update(workOrders).set(plan).where(eq(workOrders.id, id));
    res.json(await findWorkOrder(db, id));
  });

  return router;
}
