import express from "express";
import { randomUUID } from "node:crypto";
import { count, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { organisations, reviewers, reviews } from "../db/schema.ts";
import { reviewerCreate, reviewerUpdate } from "../shared/reviewers.ts";
import { HttpError, parseBody, requireChair } from "./http.ts";

type Reviewer = typeof reviewers.$inferSelect;

export function reviewersRouter(db: Db): express.Router {
  const router = express.Router();

  const toJson = (r: Reviewer) => ({
    id: r.id,
    userName: r.userName,
    fullName: r.fullName,
    organisationId: r.organisationId,
  });

  async function find(id: string): Promise<Reviewer> {
    const [r] = await db.select().from(reviewers).where(eq(reviewers.id, id));
    if (!r) throw new HttpError(404, "Reviewer not found");
    return r;
  }

  async function assertOrg(id: string): Promise<void> {
    const [o] = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.id, id));
    if (!o) throw new HttpError(400, "Unknown organisation");
  }

  async function assertUserNameFree(userName: string, exceptId?: string): Promise<void> {
    const rows = await db.select({ id: reviewers.id }).from(reviewers).where(eq(reviewers.userName, userName));
    if (rows.some((r) => r.id !== exceptId)) {
      throw new HttpError(409, `The user name "${userName}" already belongs to a reviewer`);
    }
  }

  async function hasScored(userName: string): Promise<boolean> {
    const [row] = await db.select({ n: count() }).from(reviews).where(eq(reviews.reviewerId, userName));
    return !!row && Number(row.n) > 0;
  }

  router.get("/", async (req, res) => {
    const org = typeof req.query.organisationId === "string" ? req.query.organisationId : undefined;
    const rows = await db
      .select()
      .from(reviewers)
      .where(org ? eq(reviewers.organisationId, org) : undefined)
      .orderBy(reviewers.userName);
    res.json(rows.map(toJson));
  });

  router.post("/", async (req, res) => {
    requireChair(req);
    const body = parseBody(reviewerCreate, req.body);
    await assertOrg(body.organisationId);
    await assertUserNameFree(body.userName);
    const [r] = await db
      .insert(reviewers)
      .values({ id: randomUUID(), userName: body.userName, fullName: body.fullName, organisationId: body.organisationId })
      .returning();
    res.status(201).json(toJson(r));
  });

  router.get("/:id", async (req, res) => {
    res.json(toJson(await find(req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    requireChair(req);
    const r = await find(req.params.id);
    const body = parseBody(reviewerUpdate, req.body);
    const set: Partial<typeof reviewers.$inferInsert> = {};
    if (body.organisationId !== undefined) {
      await assertOrg(body.organisationId);
      set.organisationId = body.organisationId;
    }
    if (body.userName !== undefined && body.userName !== r.userName) {
      await assertUserNameFree(body.userName, r.id);
      if (await hasScored(r.userName)) {
        throw new HttpError(409, "This reviewer has scored applications, so their user name cannot change");
      }
      set.userName = body.userName;
    }
    if (body.fullName !== undefined) set.fullName = body.fullName;
    let updated = r;
    if (Object.keys(set).length > 0) {
      [updated] = await db.update(reviewers).set(set).where(eq(reviewers.id, r.id)).returning();
    }
    res.json(toJson(updated));
  });

  router.delete("/:id", async (req, res) => {
    requireChair(req);
    const r = await find(req.params.id);
    if (await hasScored(r.userName)) {
      throw new HttpError(409, "This reviewer has scored applications, so they cannot be removed");
    }
    await db.delete(reviewers).where(eq(reviewers.id, r.id));
    res.status(204).end();
  });

  return router;
}
