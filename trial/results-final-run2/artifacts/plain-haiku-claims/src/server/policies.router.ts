import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { asc, eq, sql } from 'drizzle-orm';
import { claims, policies } from '../db/schema.ts';
import { PolicyInput, PolicyPatch } from '../shared/policy.ts';
import { requireActor, requireRole } from './auth.ts';
import type { AppDeps } from './deps.ts';
import { HttpError, parseBody, queryText } from './errors.ts';
import { loadPolicy } from './load.ts';
import { claimViews, policyViews } from './views.ts';

export function policiesRouter({ db }: AppDeps): Router {
  const router = Router();

  async function numberTaken(number: string, exceptId?: string): Promise<boolean> {
    const rows = await db.select({ id: policies.id }).from(policies).where(eq(policies.number, number));
    return rows.some((r) => r.id !== exceptId);
  }

  router.get('/', async (req, res) => {
    const product = queryText(req.query.product);
    const rows = await db
      .select()
      .from(policies)
      .where(product ? eq(policies.product, product) : undefined)
      .orderBy(asc(policies.seq));
    res.json(await policyViews(db, rows));
  });

  router.post('/', async (req, res) => {
    const input = parseBody(PolicyInput, req.body);
    if (await numberTaken(input.number)) throw new HttpError(409, `Policy number ${input.number} is already taken`);
    const [row] = await db.insert(policies).values({ id: randomUUID(), ...input }).returning();
    res.status(201).json((await policyViews(db, [row]))[0]);
  });

  router.get('/:id', async (req, res) => {
    const row = await loadPolicy(db, req.params.id);
    res.json((await policyViews(db, [row]))[0]);
  });

  router.patch('/:id', async (req, res) => {
    const current = await loadPolicy(db, req.params.id);
    const input = parseBody(PolicyPatch, req.body);
    if (input.number !== undefined && (await numberTaken(input.number, current.id))) {
      throw new HttpError(409, `Policy number ${input.number} is already taken`);
    }
    if (Object.keys(input).length > 0) {
      await db.update(policies).set(input).where(eq(policies.id, current.id));
    }
    const row = await loadPolicy(db, current.id);
    res.json((await policyViews(db, [row]))[0]);
  });

  router.delete('/:id', async (req, res) => {
    const actor = requireActor(req);
    requireRole(actor, ['manager'], 'Only a manager can delete a policy');
    const policy = await loadPolicy(db, req.params.id);
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(claims)
      .where(eq(claims.policyId, policy.id));
    if (n > 0) throw new HttpError(409, 'This policy still has claims and cannot be deleted');
    await db.delete(policies).where(eq(policies.id, policy.id));
    res.status(204).end();
  });

  router.get('/:id/claims', async (req, res) => {
    const policy = await loadPolicy(db, req.params.id);
    const rows = await db
      .select()
      .from(claims)
      .where(eq(claims.policyId, policy.id))
      .orderBy(asc(claims.seq));
    res.json(await claimViews(db, rows));
  });

  return router;
}
