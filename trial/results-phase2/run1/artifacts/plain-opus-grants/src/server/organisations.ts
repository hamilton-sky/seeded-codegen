import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { organisations, proposals, reviewers } from "../db/schema.ts";
import { organisationCreateSchema, organisationPatchSchema } from "../shared/organisation.ts";
import type { Organisation } from "../shared/organisation.ts";
import { HttpError, parseBody, requireChair, serial } from "./http.ts";

export function organisationsRouter(db: Db) {
  const router = Router();

  const columns = {
    id: organisations.id,
    name: organisations.name,
    website: organisations.website,
    proposalCount: sql<number>`(select count(*)::int from ${proposals} where ${proposals.organisationId} = ${organisations.id})`,
  };

  async function find(id: string): Promise<Organisation> {
    const rows = await db.select(columns).from(organisations).where(eq(organisations.id, id));
    const row = rows[0];
    if (!row) throw new HttpError(404, "Organisation not found");
    return { ...row, proposalCount: Number(row.proposalCount) };
  }

  async function assertNameFree(name: string, exceptId?: string) {
    const nameMatch = sql`lower(${organisations.name}) = lower(${name})`;
    const rows = await db
      .select({ id: organisations.id })
      .from(organisations)
      .where(exceptId ? and(nameMatch, ne(organisations.id, exceptId)) : nameMatch);
    if (rows.length > 0) throw new HttpError(409, `An organisation named "${name}" already exists`);
  }

  router.get("/", async (_req, res) => {
    const rows = await db.select(columns).from(organisations).orderBy(asc(organisations.name));
    res.json(rows.map((r) => ({ ...r, proposalCount: Number(r.proposalCount) })));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(organisationCreateSchema, req.body);
    const created = await serial(async () => {
      await assertNameFree(input.name);
      const id = randomUUID();
      await db.insert(organisations).values({ id, name: input.name, website: input.website ?? null });
      return find(id);
    });
    res.status(201).json(created);
  });

  router.get("/:id", async (req, res) => {
    res.json(await find(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    requireChair(req);
    const updated = await serial(async () => {
      await find(req.params.id);
      const input = parseBody(organisationPatchSchema, req.body);
      if (input.name !== undefined) await assertNameFree(input.name, req.params.id);
      const changes: { name?: string; website?: string | null } = {};
      if (input.name !== undefined) changes.name = input.name;
      if (input.website !== undefined) changes.website = input.website;
      if (Object.keys(changes).length > 0) {
        await db.update(organisations).set(changes).where(eq(organisations.id, req.params.id));
      }
      return find(req.params.id);
    });
    res.json(updated);
  });

  router.delete("/:id", async (req, res) => {
    requireChair(req);
    await serial(async () => {
      const org = await find(req.params.id);
      if (org.proposalCount > 0) {
        throw new HttpError(409, "This organisation has applications and can't be removed");
      }
      const members = await db
        .select({ id: reviewers.id })
        .from(reviewers)
        .where(eq(reviewers.organisationId, org.id));
      if (members.length > 0) throw new HttpError(409, "This organisation has reviewers and can't be removed");
      await db.delete(organisations).where(eq(organisations.id, org.id));
    });
    res.status(204).end();
  });

  return router;
}
