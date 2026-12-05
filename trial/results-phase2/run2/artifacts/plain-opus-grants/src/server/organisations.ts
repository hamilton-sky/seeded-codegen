import express from "express";
import { randomUUID } from "node:crypto";
import { count, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { organisations, proposals, reviewers } from "../db/schema.ts";
import { organisationCreate, organisationUpdate } from "../shared/organisations.ts";
import { HttpError, parseBody, requireChair } from "./http.ts";

type Org = typeof organisations.$inferSelect;

export function organisationsRouter(db: Db): express.Router {
  const router = express.Router();

  const toJson = (o: Org, proposalCount: number) => ({
    id: o.id,
    name: o.name,
    website: o.website ?? null,
    proposalCount,
  });

  async function proposalCount(id: string): Promise<number> {
    const [row] = await db.select({ n: count() }).from(proposals).where(eq(proposals.organisationId, id));
    return row ? Number(row.n) : 0;
  }

  async function find(id: string): Promise<Org> {
    const [o] = await db.select().from(organisations).where(eq(organisations.id, id));
    if (!o) throw new HttpError(404, "Organisation not found");
    return o;
  }

  async function assertNameFree(name: string, exceptId?: string): Promise<void> {
    const rows = await db
      .select({ id: organisations.id })
      .from(organisations)
      .where(sql`lower(${organisations.name}) = lower(${name})`);
    if (rows.some((r) => r.id !== exceptId)) {
      throw new HttpError(409, `An organisation named "${name}" already exists`);
    }
  }

  async function assertNotInUse(id: string, doing: string): Promise<void> {
    const n = await proposalCount(id);
    const [r] = await db.select({ n: count() }).from(reviewers).where(eq(reviewers.organisationId, id));
    if (n > 0 || (r && Number(r.n) > 0)) {
      throw new HttpError(409, `This organisation has applications or reviewers, so it cannot be ${doing}`);
    }
  }

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(organisations).orderBy(organisations.name);
    const counts = await db
      .select({ id: proposals.organisationId, n: count() })
      .from(proposals)
      .groupBy(proposals.organisationId);
    const byOrg = new Map(counts.map((c) => [c.id, Number(c.n)]));
    res.json(rows.map((o) => toJson(o, byOrg.get(o.id) ?? 0)));
  });

  router.post("/", async (req, res) => {
    const body = parseBody(organisationCreate, req.body);
    await assertNameFree(body.name);
    const [o] = await db
      .insert(organisations)
      .values({ id: randomUUID(), name: body.name, website: body.website ?? null })
      .returning();
    res.status(201).json(toJson(o, 0));
  });

  router.get("/:id", async (req, res) => {
    const o = await find(req.params.id);
    res.json(toJson(o, await proposalCount(o.id)));
  });

  router.patch("/:id", async (req, res) => {
    requireChair(req);
    const o = await find(req.params.id);
    const body = parseBody(organisationUpdate, req.body);
    await assertNotInUse(o.id, "changed");
    const set: Partial<typeof organisations.$inferInsert> = {};
    if (body.name !== undefined) {
      await assertNameFree(body.name, o.id);
      set.name = body.name;
    }
    if (body.website !== undefined) set.website = body.website;
    let updated = o;
    if (Object.keys(set).length > 0) {
      [updated] = await db.update(organisations).set(set).where(eq(organisations.id, o.id)).returning();
    }
    res.json(toJson(updated, await proposalCount(o.id)));
  });

  router.delete("/:id", async (req, res) => {
    requireChair(req);
    const o = await find(req.params.id);
    await assertNotInUse(o.id, "removed");
    await db.delete(organisations).where(eq(organisations.id, o.id));
    res.status(204).end();
  });

  return router;
}
