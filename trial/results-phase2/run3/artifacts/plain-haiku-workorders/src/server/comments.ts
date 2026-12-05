import { Router } from 'express';
import { asc, count, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Db } from '../db/client.ts';
import { comments, workOrders } from '../db/schema.ts';
import { commentCreate, commentQuery } from '../shared/comments.ts';
import { isOpen, type CommentRow, type Status } from '../shared/types.ts';
import { HttpError, parseWith, requireCaller } from './http.ts';

type CommentDbRow = typeof comments.$inferSelect;

function toRow(c: CommentDbRow): CommentRow {
  return { id: c.id, workOrderId: c.workOrderId, body: c.body, authorId: c.authorId, createdAt: c.createdAt.toISOString() };
}

export function commentsRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const query = parseWith(commentQuery, req.query);
    const where = query.workOrderId ? eq(comments.workOrderId, query.workOrderId) : undefined;
    const [{ total }] = await db.select({ total: count() }).from(comments).where(where);
    const rows = await db
      .select()
      .from(comments)
      .where(where)
      .orderBy(asc(comments.createdAt), asc(comments.id))
      .limit(query.limit)
      .offset(query.offset);
    res.json({ items: rows.map(toRow), total });
  });

  router.post('/', async (req, res) => {
    const caller = requireCaller(req);
    const body = parseWith(commentCreate, req.body);
    const [wo] = await db.select({ status: workOrders.status }).from(workOrders).where(eq(workOrders.id, body.workOrderId));
    if (!wo) throw new HttpError(400, 'unknown work order');
    if (!isOpen(wo.status as Status)) throw new HttpError(409, `the work order is already ${wo.status}`);
    const id = randomUUID();
    await db.insert(comments).values({
      id,
      workOrderId: body.workOrderId,
      body: body.body,
      authorId: caller.id,
      createdAt: new Date(),
    });
    const [row] = await db.select().from(comments).where(eq(comments.id, id));
    res.status(201).json(toRow(row));
  });

  router.get('/:id', async (req, res) => {
    const [row] = await db.select().from(comments).where(eq(comments.id, req.params.id));
    if (!row) throw new HttpError(404, 'comment not found');
    res.json(toRow(row));
  });

  router.delete('/:id', async (req, res) => {
    const caller = requireCaller(req);
    const [row] = await db.select().from(comments).where(eq(comments.id, req.params.id));
    if (!row) throw new HttpError(404, 'comment not found');
    if (caller.id !== row.authorId && caller.role !== 'supervisor') {
      throw new HttpError(403, 'only the author or a supervisor may take back this comment');
    }
    await db.delete(comments).where(eq(comments.id, row.id));
    res.status(204).end();
  });

  return router;
}
