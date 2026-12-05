import { Router } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import * as s from "../db/schema.ts";
import { reviewerCreate, reviewerUpdate } from "../shared/reviewers.ts";
import { fail, parseBody, requireChair } from "./http.ts";
import { findReviewer, organisationExists, reviewerView } from "./domain.ts";

export function reviewersRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(s.reviewers).orderBy(s.reviewers.fullName);
    res.json(rows.map(reviewerView));
  });

  router.post("/", async (req, res) => {
    requireChair(req);
    const input = parseBody(reviewerCreate, req.body);
    if (!(await organisationExists(db, input.organisationId))) fail(400, "organisationId: unknown organisation");
    const taken = await db.select({ id: s.reviewers.id }).from(s.reviewers).where(eq(s.reviewers.userName, input.userName));
    if (taken.length) fail(409, "A reviewer with this user name already exists");
    const [row] = await db
      .insert(s.reviewers)
      .values({
        id: randomUUID(),
        userName: input.userName,
        fullName: input.fullName,
        organisationId: input.organisationId,
        createdAt: Date.now(),
      })
      .returning();
    res.status(201).json(reviewerView(row));
  });

  router.get("/:id", async (req, res) => {
    res.json(reviewerView(await findReviewer(db, req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    requireChair(req);
    const input = parseBody(reviewerUpdate, req.body);
    const current = await findReviewer(db, req.params.id);
    if (input.organisationId !== undefined && !(await organisationExists(db, input.organisationId))) {
      fail(400, "organisationId: unknown organisation");
    }
    if (input.userName !== undefined && input.userName !== current.userName) {
      const reviews = await db.select({ id: s.reviews.id }).from(s.reviews).where(eq(s.reviews.reviewerId, current.userName)).limit(1);
      if (reviews.length) fail(409, "This reviewer has scored applications and their user name cannot change");
      const taken = await db.select({ id: s.reviewers.id }).from(s.reviewers).where(eq(s.reviewers.userName, input.userName));
      if (taken.length) fail(409, "A reviewer with this user name already exists");
    }
    const patch: { userName?: string; fullName?: string; organisationId?: string } = {};
    if (input.userName !== undefined) patch.userName = input.userName;
    if (input.fullName !== undefined) patch.fullName = input.fullName;
    if (input.organisationId !== undefined) patch.organisationId = input.organisationId;
    let row = current;
    if (Object.keys(patch).length > 0) {
      [row] = await db.update(s.reviewers).set(patch).where(eq(s.reviewers.id, current.id)).returning();
    }
    res.json(reviewerView(row));
  });

  router.delete("/:id", async (req, res) => {
    requireChair(req);
    const current = await findReviewer(db, req.params.id);
    const reviews = await db.select({ id: s.reviews.id }).from(s.reviews).where(eq(s.reviews.reviewerId, current.userName)).limit(1);
    if (reviews.length) fail(409, "This reviewer has scored applications and cannot be removed");
    await db.delete(s.reviewers).where(eq(s.reviewers.id, current.id));
    res.status(204).end();
  });

  return router;
}
