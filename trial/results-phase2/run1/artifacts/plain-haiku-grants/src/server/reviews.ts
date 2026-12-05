import { Router, type Request } from "express";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import * as s from "../db/schema.ts";
import { reviewCreate, reviewUpdate } from "../shared/reviews.ts";
import { fail, parseBody, requireUser } from "./http.ts";
import {
  SCORES_NEEDED,
  findProposal,
  findReview,
  reviewView,
  type ProposalRow,
  type ReviewRow,
} from "./domain.ts";

function queryText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** A review can only be changed by its reviewer while the application is under review. */
function assertOwnReviewOpen(req: Request, review: ReviewRow, proposal: ProposalRow): void {
  if (review.reviewerId !== requireUser(req)) fail(403, "Only the reviewer who gave this score can change it");
  if (proposal.status !== "in-review") fail(409, "Scores can only be changed while the application is under review");
}

export function reviewsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const proposalId = queryText(req.query.proposalId);
    const rows = proposalId
      ? await db.select().from(s.reviews).where(eq(s.reviews.proposalId, proposalId))
      : await db.select().from(s.reviews);
    res.json(rows.map(reviewView));
  });

  // Only reviewers on the chair's list may score, once per application, never their own organisation's.
  router.post("/", async (req, res) => {
    const userId = requireUser(req);
    const input = parseBody(reviewCreate, req.body);
    const [proposal] = await db.select().from(s.proposals).where(eq(s.proposals.id, input.proposalId)).limit(1);
    if (!proposal) fail(400, "proposalId: unknown application");
    const [reviewer] = await db.select().from(s.reviewers).where(eq(s.reviewers.userName, userId)).limit(1);
    if (!reviewer) fail(403, "Only reviewers on the panel list can score");
    if (reviewer.organisationId === proposal.organisationId) {
      fail(403, "Reviewers cannot score an application from their own organisation");
    }
    if (proposal.status !== "in-review") fail(409, "Scores can only be given while the application is under review");
    const existing = await db.select().from(s.reviews).where(eq(s.reviews.proposalId, proposal.id));
    if (existing.some((v) => v.reviewerId === userId)) fail(409, "You have already scored this application");
    if (existing.length >= SCORES_NEEDED) fail(409, "This application already has its three scores");
    const [row] = await db
      .insert(s.reviews)
      .values({
        id: randomUUID(),
        proposalId: proposal.id,
        reviewerId: userId,
        score: input.score,
        comments: input.comments ?? null,
        createdAt: Date.now(),
      })
      .returning();
    res.status(201).json(reviewView(row));
  });

  router.get("/:id", async (req, res) => {
    res.json(reviewView(await findReview(db, req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    requireUser(req);
    const input = parseBody(reviewUpdate, req.body);
    const current = await findReview(db, req.params.id);
    const proposal = await findProposal(db, current.proposalId);
    assertOwnReviewOpen(req, current, proposal);
    const patch: { score?: number; comments?: string | null } = {};
    if (input.score !== undefined) patch.score = input.score;
    if (input.comments !== undefined) patch.comments = input.comments;
    let row = current;
    if (Object.keys(patch).length > 0) {
      [row] = await db.update(s.reviews).set(patch).where(eq(s.reviews.id, current.id)).returning();
    }
    res.json(reviewView(row));
  });

  router.delete("/:id", async (req, res) => {
    requireUser(req);
    const current = await findReview(db, req.params.id);
    const proposal = await findProposal(db, current.proposalId);
    assertOwnReviewOpen(req, current, proposal);
    await db.delete(s.reviews).where(and(eq(s.reviews.id, current.id)));
    res.status(204).end();
  });

  return router;
}
