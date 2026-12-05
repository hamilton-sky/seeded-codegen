import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { asc, count, eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { reviewers, reviews } from '../db/schema.ts';
import { reviewerPatchSchema, reviewerSchema } from '../shared/reviewers.ts';
import { conflict, notFound, parseBody, readCaller, requireChair } from './common.ts';
import { ensureOrganisation } from './organisations.ts';

type ReviewerRecord = typeof reviewers.$inferSelect;

async function findReviewer(db: Db, id: string): Promise<ReviewerRecord> {
  const [row] = await db.select().from(reviewers).where(eq(reviewers.id, id));
  if (!row) throw notFound('Reviewer not found');
  return row;
}

async function assertUserNameFree(db: Db, userName: string, exceptId?: string): Promise<void> {
  const [hit] = await db.select({ id: reviewers.id }).from(reviewers).where(eq(reviewers.userName, userName));
  if (hit && hit.id !== exceptId) throw conflict('A reviewer with this user name already exists');
}

export function reviewersRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json(await db.select().from(reviewers).orderBy(asc(reviewers.fullName)));
  });

  router.get('/:id', async (req, res) => {
    res.json(await findReviewer(db, req.params.id));
  });

  router.post('/', async (req, res) => {
    requireChair(readCaller(req));
    const body = parseBody(reviewerSchema, req.body);
    await ensureOrganisation(db, body.organisationId);
    await assertUserNameFree(db, body.userName);
    const id = randomUUID();
    await db.insert(reviewers).values({ id, ...body });
    res.status(201).json(await findReviewer(db, id));
  });

  router.patch('/:id', async (req, res) => {
    requireChair(readCaller(req));
    const current = await findReviewer(db, req.params.id);
    const body = parseBody(reviewerPatchSchema, req.body);
    if (body.organisationId !== undefined) await ensureOrganisation(db, body.organisationId);
    if (body.userName !== undefined && body.userName !== current.userName) {
      await assertUserNameFree(db, body.userName, current.id);
      const [{ n }] = await db.select({ n: count() }).from(reviews).where(eq(reviews.reviewerId, current.userName));
      if (n > 0) throw conflict('This reviewer has scored applications and cannot change user name');
    }
    if (Object.keys(body).length > 0) {
      await db.update(reviewers).set(body).where(eq(reviewers.id, current.id));
    }
    res.json(await findReviewer(db, current.id));
  });

  router.delete('/:id', async (req, res) => {
    requireChair(readCaller(req));
    const current = await findReviewer(db, req.params.id);
    const [{ n }] = await db.select({ n: count() }).from(reviews).where(eq(reviews.reviewerId, current.userName));
    if (n > 0) throw conflict('A reviewer who has scored an application cannot be removed');
    await db.delete(reviewers).where(eq(reviewers.id, current.id));
    res.status(204).end();
  });

  return router;
}
