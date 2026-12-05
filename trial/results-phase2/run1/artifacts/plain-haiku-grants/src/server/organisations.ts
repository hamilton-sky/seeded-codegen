import { Router } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import * as s from "../db/schema.ts";
import { organisationCreate, organisationUpdate } from "../shared/organisations.ts";
import { fail, parseBody, requireChair } from "./http.ts";
import { findOrganisation, organisationViews } from "./domain.ts";

export function organisationsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(s.organisations).orderBy(s.organisations.name);
    res.json(await organisationViews(db, rows));
  });

  // Anyone may add an organisation.
  router.post("/", async (req, res) => {
    const input = parseBody(organisationCreate, req.body);
    const taken = await db.select({ id: s.organisations.id }).from(s.organisations).where(eq(s.organisations.name, input.name));
    if (taken.length) fail(409, "An organisation with this name already exists");
    const [row] = await db
      .insert(s.organisations)
      .values({
        id: randomUUID(),
        name: input.name,
        website: input.website || null,
        createdAt: Date.now(),
      })
      .returning();
    res.status(201).json((await organisationViews(db, [row]))[0]);
  });

  router.get("/:id", async (req, res) => {
    const row = await findOrganisation(db, req.params.id);
    res.json((await organisationViews(db, [row]))[0]);
  });

  router.patch("/:id", async (req, res) => {
    requireChair(req);
    const input = parseBody(organisationUpdate, req.body);
    const current = await findOrganisation(db, req.params.id);
    if (input.name !== undefined && input.name !== current.name) {
      const taken = await db.select({ id: s.organisations.id }).from(s.organisations).where(eq(s.organisations.name, input.name));
      if (taken.length) fail(409, "An organisation with this name already exists");
    }
    const patch: { name?: string; website?: string | null } = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.website !== undefined) patch.website = input.website || null;
    let row = current;
    if (Object.keys(patch).length > 0) {
      [row] = await db.update(s.organisations).set(patch).where(eq(s.organisations.id, current.id)).returning();
    }
    res.json((await organisationViews(db, [row]))[0]);
  });

  router.delete("/:id", async (req, res) => {
    requireChair(req);
    const current = await findOrganisation(db, req.params.id);
    const proposals = await db.select({ id: s.proposals.id }).from(s.proposals).where(eq(s.proposals.organisationId, current.id)).limit(1);
    const reviewers = await db.select({ id: s.reviewers.id }).from(s.reviewers).where(eq(s.reviewers.organisationId, current.id)).limit(1);
    if (proposals.length || reviewers.length) {
      fail(409, "This organisation still has applications or reviewers");
    }
    await db.delete(s.organisations).where(eq(s.organisations.id, current.id));
    res.status(204).end();
  });

  return router;
}
