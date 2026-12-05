import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { and, asc, count, eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { proposals, reviews } from '../db/schema.ts';
import {
  FUNDING_MIN_AVERAGE,
  MOVES,
  REQUIRED_SCORES,
  proposalPatchSchema,
  proposalSchema,
  type Move,
  type ProposalStatus,
} from '../shared/proposals.ts';
import { conflict, forbidden, notFound, parseBody, readCaller, requireChair, requireUser, type Caller } from './common.ts';
import { ensureOrganisation } from './organisations.ts';
import { buildWhere, loadProposal, parseListFilters, proposalColumns, toProposal } from './proposal-queries.ts';
import { toReview } from './reviews.ts';

type ProposalRecord = typeof proposals.$inferSelect;

async function findProposal(db: Db, id: string): Promise<ProposalRecord> {
  const [row] = await db.select().from(proposals).where(eq(proposals.id, id));
  if (!row) throw notFound('Application not found');
  return row;
}

// Works out the status a move leads to, or throws the refusal.
async function nextStatus(db: Db, row: ProposalRecord, move: Move, caller: Caller): Promise<ProposalStatus> {
  const status = row.status as ProposalStatus;
  if (move === 'submit' || move === 'withdraw') {
    if (requireUser(caller) !== row.applicantId) throw forbidden('Only the applicant can do this');
  } else {
    requireChair(caller);
  }
  switch (move) {
    case 'submit':
      if (status !== 'draft') throw conflict('Only a draft can be submitted');
      return 'submitted';
    case 'review':
      if (status !== 'submitted') throw conflict('Only a submitted application can be sent for review');
      return 'in-review';
    case 'withdraw':
      if (status !== 'draft' && status !== 'submitted') {
        throw conflict('An application can only be withdrawn before review starts');
      }
      return 'withdrawn';
    default:
      break;
  }
  if (status !== 'in-review') throw conflict('Only an application under review can be decided');
  const scores = (await db.select({ score: reviews.score }).from(reviews).where(eq(reviews.proposalId, row.id))).map(
    (r) => r.score,
  );
  if (scores.length < REQUIRED_SCORES) {
    throw conflict(`An application needs ${REQUIRED_SCORES} scores before the chair decides it`);
  }
  if (move === 'fund') {
    const average = scores.reduce((a, b) => a + b, 0) / scores.length;
    if (average < FUNDING_MIN_AVERAGE) {
      throw conflict(`Only applications with an average of at least ${FUNDING_MIN_AVERAGE} can be funded`);
    }
    return 'funded';
  }
  return 'declined';
}

export function proposalsRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const filters = parseListFilters(req.query);
    const where = buildWhere(filters);
    const rows = await db
      .select(proposalColumns)
      .from(proposals)
      .where(where)
      .orderBy(asc(proposals.title))
      .limit(filters.limit)
      .offset(filters.offset);
    const [{ total }] = await db.select({ total: count() }).from(proposals).where(where);
    res.json({ items: rows.map(toProposal), total });
  });

  router.post('/', async (req, res) => {
    const userId = requireUser(readCaller(req));
    const body = parseBody(proposalSchema, req.body);
    await ensureOrganisation(db, body.organisationId);
    const id = randomUUID();
    await db.insert(proposals).values({
      id,
      organisationId: body.organisationId,
      title: body.title,
      summary: body.summary,
      amountCents: Math.round(body.amountRequested * 100),
      status: 'draft',
      applicantId: userId,
    });
    res.status(201).json(await loadProposal(db, id));
  });

  router.get('/:id', async (req, res) => {
    res.json(await loadProposal(db, req.params.id));
  });

  router.patch('/:id', async (req, res) => {
    const userId = requireUser(readCaller(req));
    const row = await findProposal(db, req.params.id);
    if (row.applicantId !== userId) throw forbidden('Only the applicant can change this application');
    const body = parseBody(proposalPatchSchema, req.body);
    if (row.status !== 'draft') throw conflict('Only a draft can be changed');
    if (body.organisationId !== undefined) await ensureOrganisation(db, body.organisationId);
    const patch: Partial<typeof proposals.$inferInsert> = {};
    if (body.organisationId !== undefined) patch.organisationId = body.organisationId;
    if (body.title !== undefined) patch.title = body.title;
    if (body.summary !== undefined) patch.summary = body.summary;
    if (body.amountRequested !== undefined) patch.amountCents = Math.round(body.amountRequested * 100);
    if (Object.keys(patch).length > 0) await db.update(proposals).set(patch).where(eq(proposals.id, row.id));
    res.json(await loadProposal(db, row.id));
  });

  router.delete('/:id', async (req, res) => {
    const userId = requireUser(readCaller(req));
    const row = await findProposal(db, req.params.id);
    if (row.applicantId !== userId) throw forbidden('Only the applicant can delete this application');
    if (row.status !== 'draft') throw conflict('Only a draft can be deleted');
    await db.delete(proposals).where(eq(proposals.id, row.id));
    res.status(204).end();
  });

  router.get('/:id/reviews', async (req, res) => {
    const row = await findProposal(db, req.params.id);
    const rows = await db.select().from(reviews).where(eq(reviews.proposalId, row.id));
    res.json(rows.map(toReview));
  });

  router.post('/:id/:move', async (req, res) => {
    const move = req.params.move;
    if (!(MOVES as readonly string[]).includes(move)) throw notFound('Unknown move');
    const row = await findProposal(db, req.params.id);
    const next = await nextStatus(db, row, move as Move, readCaller(req));
    await db
      .update(proposals)
      .set({ status: next })
      .where(and(eq(proposals.id, row.id), eq(proposals.status, row.status)));
    res.json(await loadProposal(db, row.id));
  });

  return router;
}

export { toProposal };
