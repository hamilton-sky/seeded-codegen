import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { assessments, claimItems, claims, policies } from '../db/schema.ts';
import { ClaimInput, ClaimPatch, type ClaimStatus } from '../shared/claim.ts';
import { requireActor, requireRole, type Role } from './auth.ts';
import type { AppDeps } from './deps.ts';
import { HttpError, intQuery, parseBody, queryText } from './errors.ts';
import { loadClaim, loadPolicy } from './load.ts';
import { assessmentView, claimViews, itemView } from './views.ts';

type Move = {
  from: ClaimStatus[];
  to: ClaimStatus;
  owner?: boolean;
  roles?: Role[];
  needsItems?: boolean;
  needsAssessment?: boolean;
  notify?: 'claim.approved' | 'claim.paid';
};

const moves: Record<string, Move> = {
  submit: { from: ['draft'], to: 'submitted', owner: true, needsItems: true },
  withdraw: { from: ['draft', 'submitted'], to: 'withdrawn', owner: true },
  review: { from: ['submitted'], to: 'in-review', roles: ['adjuster', 'manager'] },
  approve: {
    from: ['in-review'],
    to: 'approved',
    roles: ['adjuster', 'manager'],
    needsAssessment: true,
    notify: 'claim.approved',
  },
  deny: { from: ['in-review'], to: 'denied', roles: ['adjuster', 'manager'], needsAssessment: true },
  appeal: { from: ['denied'], to: 'in-review', owner: true },
  pay: { from: ['approved'], to: 'paid', roles: ['finance'], notify: 'claim.paid' },
  lapse: { from: ['draft'], to: 'lapsed', roles: ['manager'] },
};

export function claimsRouter({ db, payments }: AppDeps): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const status = queryText(req.query.status);
    const cause = queryText(req.query.cause);
    const policyId = queryText(req.query.policyId);
    const limit = intQuery(req.query.limit, 'limit', 10, 1, 100);
    const offset = intQuery(req.query.offset, 'offset', 0, 0, Number.MAX_SAFE_INTEGER);
    const where = and(
      status ? eq(claims.status, status) : undefined,
      cause ? eq(claims.cause, cause) : undefined,
      policyId ? eq(claims.policyId, policyId) : undefined,
    );
    const [{ total }] = await db
      .select({ total: sql<number>`count(*)`.mapWith(Number) })
      .from(claims)
      .where(where);
    const rows = await db.select().from(claims).where(where).orderBy(asc(claims.seq)).limit(limit).offset(offset);
    res.json({ items: await claimViews(db, rows), total });
  });

  router.post('/', async (req, res) => {
    const actor = requireActor(req);
    const input = parseBody(ClaimInput, req.body);
    const [policy] = await db.select({ id: policies.id }).from(policies).where(eq(policies.id, input.policyId));
    if (!policy) throw new HttpError(400, `No policy with id ${input.policyId}`);
    const [row] = await db
      .insert(claims)
      .values({
        id: randomUUID(),
        policyId: input.policyId,
        summary: input.summary,
        cause: input.cause,
        incidentDate: input.incidentDate,
        fileBy: input.fileBy ?? null,
        status: 'draft',
        claimantId: actor.id,
      })
      .returning();
    res.status(201).json((await claimViews(db, [row]))[0]);
  });

  router.get('/:id', async (req, res) => {
    const row = await loadClaim(db, req.params.id);
    res.json((await claimViews(db, [row]))[0]);
  });

  router.patch('/:id', async (req, res) => {
    const actor = requireActor(req);
    const claim = await loadClaim(db, req.params.id);
    if (claim.claimantId !== actor.id) throw new HttpError(403, 'Only the claimant can change this claim');
    const input = parseBody(ClaimPatch, req.body);
    if (claim.status !== 'draft' && claim.status !== 'submitted') {
      throw new HttpError(409, `A claim that is ${claim.status} can no longer be changed`);
    }
    const values: Partial<typeof claims.$inferInsert> = {};
    if (input.summary !== undefined) values.summary = input.summary;
    if (input.cause !== undefined) values.cause = input.cause;
    if (input.incidentDate !== undefined) values.incidentDate = input.incidentDate;
    if (input.fileBy !== undefined) values.fileBy = input.fileBy ?? null;
    if (Object.keys(values).length > 0) await db.update(claims).set(values).where(eq(claims.id, claim.id));
    const row = await loadClaim(db, claim.id);
    res.json((await claimViews(db, [row]))[0]);
  });

  router.delete('/:id', async (req, res) => {
    const actor = requireActor(req);
    requireRole(actor, ['manager'], 'Only a manager can delete a claim');
    const claim = await loadClaim(db, req.params.id);
    // claim_items and assessments are removed by the database's ON DELETE CASCADE.
    await db.delete(claims).where(eq(claims.id, claim.id));
    res.status(204).end();
  });

  router.post('/:id/:move', async (req, res) => {
    const name = req.params.move;
    if (!Object.hasOwn(moves, name)) throw new HttpError(404, `No claim move called ${name}`);
    const move = moves[name];
    const actor = requireActor(req);
    const claim = await loadClaim(db, req.params.id);
    if (move.owner && actor.id !== claim.claimantId) {
      throw new HttpError(403, `Only the claimant can ${name} this claim`);
    }
    if (move.roles) requireRole(actor, move.roles, `Only ${move.roles.join(' or ')} can ${name} a claim`);
    if (!move.from.includes(claim.status as ClaimStatus)) {
      throw new HttpError(409, `Cannot ${name} a claim that is ${claim.status}`);
    }
    if (move.needsItems) {
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)`.mapWith(Number) })
        .from(claimItems)
        .where(eq(claimItems.claimId, claim.id));
      if (n === 0) throw new HttpError(409, 'A claim needs at least one item before it is sent in');
    }
    if (move.needsAssessment) {
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)`.mapWith(Number) })
        .from(assessments)
        .where(eq(assessments.claimId, claim.id));
      if (n === 0) throw new HttpError(409, 'An assessment must be written before the claim is decided');
    }
    // The status check is repeated in the WHERE clause so two moves cannot both win.
    const updated = await db
      .update(claims)
      .set({ status: move.to })
      .where(and(eq(claims.id, claim.id), inArray(claims.status, move.from)))
      .returning();
    if (updated.length === 0) throw new HttpError(409, `Cannot ${name} a claim that has just changed`);
    if (move.notify) {
      const [view] = await claimViews(db, updated);
      await payments.notify({
        event: move.notify,
        claimId: view.id,
        status: view.status,
        claimedTotal: view.claimedTotal,
        occurredAt: new Date().toISOString(),
      });
    }
    res.json((await claimViews(db, updated))[0]);
  });

  router.get('/:id/claim-items', async (req, res) => {
    const claim = await loadClaim(db, req.params.id);
    const rows = await db
      .select()
      .from(claimItems)
      .where(eq(claimItems.claimId, claim.id))
      .orderBy(asc(claimItems.seq));
    res.json(rows.map(itemView));
  });

  router.get('/:id/assessments', async (req, res) => {
    const claim = await loadClaim(db, req.params.id);
    const rows = await db
      .select()
      .from(assessments)
      .where(eq(assessments.claimId, claim.id))
      .orderBy(asc(assessments.seq));
    res.json(rows.map(assessmentView));
  });

  return router;
}
