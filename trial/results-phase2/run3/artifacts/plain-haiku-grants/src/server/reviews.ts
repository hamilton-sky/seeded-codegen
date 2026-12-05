import { Router, type Request } from "express";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { reviewers, reviews } from "../db/schema.ts";
import { reviewInput, reviewPatch } from "../shared/review.ts";
import { HttpError, parseWith, requireUser, roleOf } from "./http.ts";
import { findProposal, loadProposal } from "./proposals.ts";

const columns = {
  id: reviews.id,
  proposalId: reviews.proposalId,
  score: reviews.score,
  comments: reviews.comments,
  reviewerId: reviews.reviewerId,
};

function shape(row: { id: string; proposalId: string; score: number; comments: string | null; reviewerId: string }) {
  return {
    id: row.id,
    proposalId: row.proposalId,
    score: row.score,
    comments: row.comments ?? null,
    reviewerId: row.reviewerId,
  };
}

export function reviewsRouter(db: Db): Router {
  const router = Router();

  async function findReview(id: string) {
    const [row] = await db.select(columns).from(reviews).where(eq(reviews.id, id));
    if (!row) throw new HttpError(404, "Review not found");
    return row;
  }

  // Only a reviewer on the chair's list may score; anyone else is refused.
  async function currentReviewer(req: Request) {
    const user = requireUser(req);
    if (roleOf(req) !== "reviewer") throw new HttpError(403, "Only reviewers can score applications");
    const [reviewer] = await db.select().from(reviewers).where(eq(reviewers.userName, user));
    if (!reviewer) throw new HttpError(403, "You are not on the reviewer list");
    return reviewer;
  }

  router.get("/", async (_req, res) => {
    const rows = await db.select(columns).from(reviews).orderBy(reviews.seq);
    res.json(rows.map(shape));
  });

  router.get("/:id", async (req, res) => {
    res.json(shape(await findReview(req.params.id)));
  });

  router.post("/", async (req, res) => {
    const reviewer = await currentReviewer(req);
    const input = parseWith(reviewInput, req.body ?? {});
    const proposal = await loadProposal(db, input.proposalId);
    if (!proposal) throw new HttpError(400, "Unknown application");
    if (proposal.organisationId === reviewer.organisationId) {
      throw new HttpError(403, "You cannot score an application from your own organisation");
    }
    if (proposal.status !== "in-review") {
      throw new HttpError(409, "Scores can only be given while the application is under review");
    }
    const [mine] = await db
      .select({ id: reviews.id })
      .from(reviews)
      .where(and(eq(reviews.proposalId, proposal.id), eq(reviews.reviewerId, reviewer.userName)));
    if (mine) throw new HttpError(409, "You have already scored this application");
    if (proposal.reviewCount >= 3) throw new HttpError(409, "This application already has three scores");
    const id = randomUUID();
    await db.insert(reviews).values({
      id,
      proposalId: proposal.id,
      score: input.score,
      comments: input.comments ?? null,
      reviewerId: reviewer.userName,
    });
    res.status(201).json(shape(await findReview(id)));
  });

  router.patch("/:id", async (req, res) => {
    const reviewer = await currentReviewer(req);
    const existing = await findReview(req.params.id);
    if (existing.reviewerId !== reviewer.userName) throw new HttpError(403, "You can only change your own score");
    const input = parseWith(reviewPatch, req.body ?? {});
    const proposal = await findProposal(db, existing.proposalId);
    if (proposal.status !== "in-review") throw new HttpError(409, "Scores can only be changed while under review");
    const changes: { score?: number; comments?: string | null } = {};
    if (input.score !== undefined) changes.score = input.score;
    if (input.comments !== undefined) changes.comments = input.comments ?? null;
    if (Object.keys(changes).length > 0) {
      await db.update(reviews).set(changes).where(eq(reviews.id, existing.id));
    }
    res.json(shape(await findReview(existing.id)));
  });

  router.delete("/:id", async (req, res) => {
    const reviewer = await currentReviewer(req);
    const existing = await findReview(req.params.id);
    if (existing.reviewerId !== reviewer.userName) throw new HttpError(403, "You can only take back your own score");
    const proposal = await findProposal(db, existing.proposalId);
    if (proposal.status !== "in-review") throw new HttpError(409, "Scores can only be taken back while under review");
    await db.delete(reviews).where(eq(reviews.id, existing.id));
    res.status(204).end();
  });

  return router;
}
