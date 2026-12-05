import { Router } from "express";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { reviewers, reviews } from "../db/schema.ts";
import { reviewerInput } from "../shared/reviewer.ts";
import { HttpError, parseWith, requireRole } from "./http.ts";
import { assertOrganisation } from "./organisations.ts";

const columns = {
  id: reviewers.id,
  userName: reviewers.userName,
  fullName: reviewers.fullName,
  organisationId: reviewers.organisationId,
};

export function reviewersRouter(db: Db): Router {
  const router = Router();

  async function findReviewer(id: string) {
    const [row] = await db.select(columns).from(reviewers).where(eq(reviewers.id, id));
    if (!row) throw new HttpError(404, "Reviewer not found");
    return row;
  }

  async function assertUserNameFree(userName: string, exceptId?: string) {
    const [taken] = await db.select({ id: reviewers.id }).from(reviewers).where(eq(reviewers.userName, userName));
    if (taken && taken.id !== exceptId) throw new HttpError(409, "A reviewer with that user name already exists");
  }

  router.get("/", async (_req, res) => {
    res.json(await db.select(columns).from(reviewers).orderBy(reviewers.seq));
  });

  router.get("/:id", async (req, res) => {
    res.json(await findReviewer(req.params.id));
  });

  router.post("/", async (req, res) => {
    requireRole(req, "chair");
    const input = parseWith(reviewerInput, req.body ?? {});
    await assertOrganisation(db, input.organisationId);
    await assertUserNameFree(input.userName);
    const id = randomUUID();
    await db.insert(reviewers).values({ id, ...input });
    res.status(201).json(await findReviewer(id));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, "chair");
    const existing = await findReviewer(req.params.id);
    const input = parseWith(reviewerInput.partial(), req.body ?? {});
    if (input.organisationId !== undefined) await assertOrganisation(db, input.organisationId);
    if (input.userName !== undefined) await assertUserNameFree(input.userName, existing.id);
    const changes: { userName?: string; fullName?: string; organisationId?: string } = {};
    if (input.userName !== undefined) changes.userName = input.userName;
    if (input.fullName !== undefined) changes.fullName = input.fullName;
    if (input.organisationId !== undefined) changes.organisationId = input.organisationId;
    if (Object.keys(changes).length > 0) {
      await db.update(reviewers).set(changes).where(eq(reviewers.id, existing.id));
    }
    res.json(await findReviewer(existing.id));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, "chair");
    const existing = await findReviewer(req.params.id);
    const [scored] = await db
      .select({ id: reviews.id })
      .from(reviews)
      .where(eq(reviews.reviewerId, existing.userName))
      .limit(1);
    if (scored) throw new HttpError(409, "This reviewer has scored applications and cannot be removed");
    await db.delete(reviewers).where(eq(reviewers.id, existing.id));
    res.status(204).end();
  });

  return router;
}
