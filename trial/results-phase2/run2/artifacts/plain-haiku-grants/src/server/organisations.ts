import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { asc, count, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { organisations, proposals, reviewers } from '../db/schema.ts';
import { organisationPatchSchema, organisationSchema } from '../shared/organisations.ts';
import type { Organisation } from '../shared/types.ts';
import { badRequest, conflict, notFound, parseBody, readCaller, requireChair } from './common.ts';

const organisationColumns = {
  id: organisations.id,
  name: organisations.name,
  website: organisations.website,
  proposalCount: sql<number>`(select count(*)::int from ${proposals} where ${proposals.organisationId} = ${organisations.id})`,
};

interface OrganisationRow {
  id: string;
  name: string;
  website: string | null;
  proposalCount: number;
}

function toOrganisation(r: OrganisationRow): Organisation {
  return { id: r.id, name: r.name, website: r.website ?? null, proposalCount: Number(r.proposalCount) };
}

async function loadOrganisation(db: Db, id: string): Promise<Organisation> {
  const [row] = await db.select(organisationColumns).from(organisations).where(eq(organisations.id, id));
  if (!row) throw notFound('Organisation not found');
  return toOrganisation(row);
}

export async function ensureOrganisation(db: Db, id: string): Promise<void> {
  const [row] = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.id, id));
  if (!row) throw badRequest('Unknown organisation');
}

async function assertNameFree(db: Db, name: string, exceptId?: string): Promise<void> {
  const [hit] = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.name, name));
  if (hit && hit.id !== exceptId) throw conflict('An organisation with this name already exists');
}

export function organisationsRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const rows = await db.select(organisationColumns).from(organisations).orderBy(asc(organisations.name));
    res.json(rows.map(toOrganisation));
  });

  // Anyone may add an organisation.
  router.post('/', async (req, res) => {
    const body = parseBody(organisationSchema, req.body);
    await assertNameFree(db, body.name);
    const id = randomUUID();
    await db.insert(organisations).values({ id, name: body.name, website: body.website ?? null });
    res.status(201).json(await loadOrganisation(db, id));
  });

  router.get('/:id', async (req, res) => {
    res.json(await loadOrganisation(db, req.params.id));
  });

  router.patch('/:id', async (req, res) => {
    requireChair(readCaller(req));
    const id = req.params.id;
    await loadOrganisation(db, id);
    const body = parseBody(organisationPatchSchema, req.body);
    if (body.name !== undefined) await assertNameFree(db, body.name, id);
    const patch: { name?: string; website?: string | null } = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.website !== undefined) patch.website = body.website ?? null;
    if (Object.keys(patch).length > 0) await db.update(organisations).set(patch).where(eq(organisations.id, id));
    res.json(await loadOrganisation(db, id));
  });

  router.delete('/:id', async (req, res) => {
    requireChair(readCaller(req));
    const id = req.params.id;
    await loadOrganisation(db, id);
    const [{ n }] = await db.select({ n: count() }).from(proposals).where(eq(proposals.organisationId, id));
    const [{ m }] = await db.select({ m: count() }).from(reviewers).where(eq(reviewers.organisationId, id));
    if (n + m > 0) throw conflict('This organisation still has applications or reviewers');
    await db.delete(organisations).where(eq(organisations.id, id));
    res.status(204).end();
  });

  return router;
}
