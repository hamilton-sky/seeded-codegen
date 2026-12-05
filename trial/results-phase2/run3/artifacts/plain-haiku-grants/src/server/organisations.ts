import { Router } from "express";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { organisations, proposals, reviewers } from "../db/schema.ts";
import { organisationInput } from "../shared/organisation.ts";
import { HttpError, parseWith, requireRole, requireUser } from "./http.ts";

const columns = {
  id: organisations.id,
  name: organisations.name,
  website: organisations.website,
  proposalCount: sql<number>`(select count(*)::int from ${proposals} where ${proposals.organisationId} = ${organisations.id})`,
};

export async function findOrganisation(db: Db, id: string) {
  const [row] = await db.select(columns).from(organisations).where(eq(organisations.id, id));
  if (!row) throw new HttpError(404, "Organisation not found");
  return row;
}

export async function assertOrganisation(db: Db, id: string): Promise<void> {
  const [row] = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.id, id));
  if (!row) throw new HttpError(400, "Unknown organisation");
}

export function organisationsRouter(db: Db): Router {
  const router = Router();

  async function assertNameFree(name: string, exceptId?: string) {
    const [taken] = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.name, name));
    if (taken && taken.id !== exceptId) throw new HttpError(409, "An organisation with that name already exists");
  }

  router.get("/", async (_req, res) => {
    res.json(await db.select(columns).from(organisations).orderBy(organisations.seq));
  });

  router.get("/:id", async (req, res) => {
    res.json(await findOrganisation(db, req.params.id));
  });

  router.post("/", async (req, res) => {
    requireUser(req);
    const input = parseWith(organisationInput, req.body ?? {});
    await assertNameFree(input.name);
    const id = randomUUID();
    await db.insert(organisations).values({ id, name: input.name, website: input.website || null });
    res.status(201).json(await findOrganisation(db, id));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, "chair");
    const existing = await findOrganisation(db, req.params.id);
    const input = parseWith(organisationInput.partial(), req.body ?? {});
    if (input.name !== undefined) await assertNameFree(input.name, existing.id);
    const changes: { name?: string; website?: string | null } = {};
    if (input.name !== undefined) changes.name = input.name;
    if (input.website !== undefined) changes.website = input.website || null;
    if (Object.keys(changes).length > 0) {
      await db.update(organisations).set(changes).where(eq(organisations.id, existing.id));
    }
    res.json(await findOrganisation(db, existing.id));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, "chair");
    const existing = await findOrganisation(db, req.params.id);
    if (existing.proposalCount > 0) throw new HttpError(409, "This organisation has applications and cannot be removed");
    const [reviewer] = await db
      .select({ id: reviewers.id })
      .from(reviewers)
      .where(eq(reviewers.organisationId, existing.id))
      .limit(1);
    if (reviewer) throw new HttpError(409, "This organisation has reviewers and cannot be removed");
    await db.delete(organisations).where(eq(organisations.id, existing.id));
    res.status(204).end();
  });

  return router;
}
