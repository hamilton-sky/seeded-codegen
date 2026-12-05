import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { organisations, proposals, reviewers } from "../db/schema.ts";
import { organisationCreate, organisationUpdate, type Organisation } from "../shared/organisations.ts";
import { conflict, isUniqueViolation, notFound, param, parseBody, requireChair, serial } from "./http.ts";

async function load(db: Db, id?: string): Promise<Organisation[]> {
  const q = db
    .select({
      id: organisations.id,
      name: organisations.name,
      website: organisations.website,
      proposalCount: sql<number>`(select count(*)::int from ${proposals} where ${proposals.organisationId} = ${organisations.id})`,
    })
    .from(organisations)
    .$dynamic();
  if (id) q.where(eq(organisations.id, id));
  return q.orderBy(asc(organisations.seq));
}

async function nameTaken(db: Db, name: string, exceptId?: string): Promise<boolean> {
  const rows = await db
    .select({ id: organisations.id })
    .from(organisations)
    .where(sql`lower(${organisations.name}) = lower(${name})`);
  return rows.some((r) => r.id !== exceptId);
}

async function inUse(db: Db, id: string): Promise<boolean> {
  const [p] = await db.select({ id: proposals.id }).from(proposals).where(eq(proposals.organisationId, id)).limit(1);
  if (p) return true;
  const [r] = await db.select({ id: reviewers.id }).from(reviewers).where(eq(reviewers.organisationId, id)).limit(1);
  return Boolean(r);
}

export function organisationsRouter(db: Db): Router {
  const r = Router();

  async function getOne(id: string): Promise<Organisation> {
    const [row] = await load(db, id);
    if (!row) throw notFound(`Organisation ${id} not found`);
    return row;
  }

  r.get("/", async (_req, res) => {
    res.json(await load(db));
  });

  r.get("/:id", async (req, res) => {
    res.json(await getOne(param(req, "id")));
  });

  r.post("/", async (req, res) => {
    const body = parseBody(organisationCreate, req.body);
    const row = await serial(async () => {
      if (await nameTaken(db, body.name)) throw conflict(`An organisation named "${body.name}" already exists`);
      const id = randomUUID();
      try {
        await db.insert(organisations).values({ id, name: body.name, website: body.website ?? null });
      } catch (e) {
        if (isUniqueViolation(e)) throw conflict(`An organisation named "${body.name}" already exists`);
        throw e;
      }
      return getOne(id);
    });
    res.status(201).json(row);
  });

  r.patch("/:id", async (req, res) => {
    requireChair(req);
    const id = param(req, "id");
    await getOne(id);
    const body = parseBody(organisationUpdate, req.body);
    const row = await serial(async () => {
      if (await inUse(db, id)) throw conflict("This organisation has applications or reviewers and cannot be changed");
      if (body.name !== undefined && (await nameTaken(db, body.name, id)))
        throw conflict(`An organisation named "${body.name}" already exists`);
      const values: Partial<typeof organisations.$inferInsert> = {};
      if (body.name !== undefined) values.name = body.name;
      if (body.website !== undefined) values.website = body.website;
      if (Object.keys(values).length) await db.update(organisations).set(values).where(eq(organisations.id, id));
      return getOne(id);
    });
    res.json(row);
  });

  r.delete("/:id", async (req, res) => {
    requireChair(req);
    const id = param(req, "id");
    await getOne(id);
    await serial(async () => {
      if (await inUse(db, id)) throw conflict("This organisation has applications or reviewers and cannot be removed");
      await db.delete(organisations).where(eq(organisations.id, id));
    });
    res.status(204).end();
  });

  return r;
}
