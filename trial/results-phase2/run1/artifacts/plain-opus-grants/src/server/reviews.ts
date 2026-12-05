import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { proposals, reviewers, reviews } from "../db/schema.ts";
import { REVIEWS_NEEDED } from "../shared/proposal.ts";
import { reviewCreateSchema, reviewPatchSchema } from "../shared/review.ts";
import type { Review } from "../shared/review.ts";
import { HttpError, parseBody, queryString, requireUser, serial } from "./http.ts";

export const reviewColumns = {
  id: reviews.id,
  proposalId: reviews.proposalId,
  score: reviews.score,
  comments: reviews.comments,
  reviewerId: reviews.reviewerId,
};

export function reviewsRouter(db: Db) {
  const router = Router();

  async function find(id: string): Promise<Review> {
    const rows = await db.select(reviewColumns).from(reviews).where(eq(reviews.id, id));
    const row = rows[0];
    if (!row) throw new HttpError(404, "Review not found");
    return row;
  }

  async function proposalStatus(id: string): Promise<{ status: string; organisationId: string } | undefined> {
    const rows = await db
      .select({ status: proposals.status, organisationId: proposals.organisationId })
      .from(proposals)
      .where(eq(proposals.id, id));
    return rows[0];
  }

  router.get("/", async (req, res) => {
    const conditions: SQL[] = [];
    const proposalId = queryString(req.query.proposalId);
    if (proposalId) conditions.push(eq(reviews.proposalId, proposalId));
    const reviewerId = queryString(req.query.reviewerId);
    if (reviewerId) conditions.push(eq(reviews.reviewerId, reviewerId));
    const rows = await db
      .select(reviewColumns)
      .from(reviews)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(reviews.createdAt), asc(reviews.id));
    res.json(rows);
  });

  router.post("/", async (req, res) => {
    const user = requireUser(req);
    const input = parseBody(reviewCreateSchema, req.body);
    const created = await serial(async () => {
      const proposal = await proposalStatus(input.proposalId);
      if (!proposal) throw new HttpError(400, "Unknown application");
      const listed = await db
        .select({ organisationId: reviewers.organisationId })
        .from(reviewers)
        .where(eq(reviewers.userName, user));
      const reviewer = listed[0];
      if (!reviewer) throw new HttpError(403, "Only reviewers on the chair's list may score applications");
      if (reviewer.organisationId === proposal.organisationId) {
        throw new HttpError(403, "Reviewers may not score an application from their own organisation");
      }
      if (proposal.status !== "in-review") {
        throw new HttpError(409, "Applications can only be scored while they are under review");
      }
      const existing = await db
        .select({ reviewerId: reviews.reviewerId })
        .from(reviews)
        .where(eq(reviews.proposalId, input.proposalId));
      if (existing.some((r) => r.reviewerId === user)) {
        throw new HttpError(409, "You have already scored this application");
      }
      if (existing.length >= REVIEWS_NEEDED) {
        throw new HttpError(409, `This application already has its ${REVIEWS_NEEDED} scores`);
      }
      const id = randomUUID();
      await db.insert(reviews).values({
        id,
        proposalId: input.proposalId,
        reviewerId: user,
        score: input.score,
        comments: input.comments ?? null,
      });
      return find(id);
    });
    res.status(201).json(created);
  });

  router.get("/:id", async (req, res) => {
    res.json(await find(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    const user = requireUser(req);
    const updated = await serial(async () => {
      const current = await find(req.params.id);
      if (current.reviewerId !== user) throw new HttpError(403, "Only the reviewer who gave a score may change it");
      const input = parseBody(reviewPatchSchema, req.body);
      const proposal = await proposalStatus(current.proposalId);
      if (!proposal || proposal.status !== "in-review") {
        throw new HttpError(409, "A score can only be changed while the application is under review");
      }
      const changes: { score?: number; comments?: string | null } = {};
      if (input.score !== undefined) changes.score = input.score;
      if (input.comments !== undefined) changes.comments = input.comments;
      if (Object.keys(changes).length > 0) {
        await db.update(reviews).set(changes).where(eq(reviews.id, current.id));
      }
      return find(current.id);
    });
    res.json(updated);
  });

  router.delete("/:id", async (req, res) => {
    const user = requireUser(req);
    await serial(async () => {
      const current = await find(req.params.id);
      if (current.reviewerId !== user) throw new HttpError(403, "Only the reviewer who gave a score may take it back");
      const proposal = await proposalStatus(current.proposalId);
      if (!proposal || proposal.status !== "in-review") {
        throw new HttpError(409, "A score can only be taken back while the application is under review");
      }
      await db.delete(reviews).where(eq(reviews.id, current.id));
    });
    res.status(204).end();
  });

  return router;
}
