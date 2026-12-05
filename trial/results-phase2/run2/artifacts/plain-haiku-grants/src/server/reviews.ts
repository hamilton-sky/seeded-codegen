import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { asc, count, eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { proposals, reviewers, reviews } from '../db/schema.ts';
import { REQUIRED_SCORES } from '../shared/proposals.ts';
import { reviewPatchSchema, reviewSchema } from '../shared/reviews.ts';
import type { Review } from '../shared/types.ts';
import { badRequest, conflict, forbidden, notFound, parseBody, readCaller, requireUser } from './common.ts';

type ReviewRecord = typeof reviews.$inferSelect;
type ProposalRecord = typeof proposals.$inferSelect;

export function toReview(r: ReviewRecord): Review {
  return { id: r.id, proposalId: r.proposalId, score: r.score, comments: r.comments ?? null, reviewerId: r.reviewerId };
}

// A reviewer is someone whose user name is on the chair's list.
export async function findReviewerByUser(db: Db, userName: string): Promise<typeof reviewers.$inferSelect | null> {
  const [row] = await db.select().from(reviewers).where(eq(reviewers.userName, userName));
  return row ?? null;
}

async function findReview(db: Db, id: string): Promise<ReviewRecord> {
  const [row] = await db.select().from(reviews).where(eq(reviews.id, id));
  if (!row) throw notFound('Review not found');
  return row;
}

async function findProposal(db: Db, id: string): Promise<ProposalRecord> {
  const [row] = await db.select().from(proposals).where(eq(proposals.id, id));
  if (!row) throw badRequest('Unknown application');
  return row;
}

export function reviewsRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json((await db.select().from(reviews).orderBy(asc(reviews.id))).map(toReview));
  });

  router.get('/:id', async (req, res) => {
    res.json(toReview(await findReview(db, req.params.id)));
  });

  router.post('/', async (req, res) => {
    const userId = requireUser(readCaller(req));
    const reviewer = await findReviewerByUser(db, userId);
    if (!reviewer) throw forbidden('Only reviewers on the panel list can score');
    const body = parseBody(reviewSchema, req.body);
    const proposal = await findProposal(db, body.proposalId);
    if (proposal.organisationId === reviewer.organisationId) {
      throw forbidden('You cannot score an application from your own organisation');
    }
    if (proposal.status !== 'in-review') throw conflict('Applications can only be scored while under review');
    const existing = await db.select().from(reviews).where(eq(reviews.proposalId, proposal.id));
    if (existing.some((r) => r.reviewerId === userId)) throw conflict('You have already scored this application');
    if (existing.length >= REQUIRED_SCORES) throw conflict('This application already has its three scores');
    const id = randomUUID();
    await db.insert(reviews).values({
      id,
      proposalId: proposal.id,
      reviewerId: userId,
      score: body.score,
      comments: body.comments ?? null,
    });
    res.status(201).json(toReview(await findReview(db, id)));
  });

  router.patch('/:id', async (req, res) => {
    const userId = requireUser(readCaller(req));
    const current = await findReview(db, req.params.id);
    if (current.reviewerId !== userId) throw forbidden('Only the reviewer can change this score');
    const body = parseBody(reviewPatchSchema, req.body);
    const proposal = await findProposal(db, current.proposalId);
    if (proposal.status !== 'in-review') throw conflict('Scores can only be changed while under review');
    const patch: { score?: number; comments?: string | null } = {};
    if (body.score !== undefined) patch.score = body.score;
    if (body.comments !== undefined) patch.comments = body.comments ?? null;
    if (Object.keys(patch).length > 0) await db.update(reviews).set(patch).where(eq(reviews.id, current.id));
    res.json(toReview(await findReview(db, current.id)));
  });

  router.delete('/:id', async (req, res) => {
    const userId = requireUser(readCaller(req));
    const current = await findReview(db, req.params.id);
    if (current.reviewerId !== userId) throw forbidden('Only the reviewer can take back this score');
    const proposal = await findProposal(db, current.proposalId);
    if (proposal.status !== 'in-review') throw conflict('Scores can only be taken back while under review');
    await db.delete(reviews).where(eq(reviews.id, current.id));
    res.status(204).end();
  });

  return router;
}
