import express from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { proposals, reviewers, reviews } from "../db/schema.ts";
import { reviewCreate, reviewUpdate } from "../shared/reviews.ts";
import { HttpError, parseBody, requireUser } from "./http.ts";
import { loadProposal, reviewJson } from "./proposal-data.ts";
import type { ReviewRow } from "./proposal-data.ts";

const MAX_REVIEWS = 3;

export function reviewsRouter(db: Db): express.Router {
  const router = express.Router();

  async function find(id: string): Promise<ReviewRow> {
    const [r] = await db.select().from(reviews).where(eq(reviews.id, id));
    if (!r) throw new HttpError(404, "Review not found");
    return r;
  }

  async function assertOpen(proposalId: string): Promise<void> {
    const p = await loadProposal(db, proposalId);
    if (p.status !== "in-review") {
      throw new HttpError(409, `Scores can only change while the application is under review; it is ${p.status}`);
    }
  }

  router.get("/", async (req, res) => {
    const proposalId = typeof req.query.proposalId === "string" ? req.query.proposalId : undefined;
    const reviewerId = typeof req.query.reviewerId === "string" ? req.query.reviewerId : undefined;
    const conds = [];
    if (proposalId) conds.push(eq(reviews.proposalId, proposalId));
    if (reviewerId) conds.push(eq(reviews.reviewerId, reviewerId));
    const rows = await db
      .select()
      .from(reviews)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(asc(reviews.createdAt), asc(reviews.id));
    res.json(rows.map(reviewJson));
  });

  router.post("/", async (req, res) => {
    const user = requireUser(req);
    const body = parseBody(reviewCreate, req.body);
    const [p] = await db.select().from(proposals).where(eq(proposals.id, body.proposalId));
    if (!p) throw new HttpError(400, "Unknown application");
    const [reviewer] = await db.select().from(reviewers).where(eq(reviewers.userName, user));
    if (!reviewer) throw new HttpError(403, "Only reviewers on the panel's list may score applications");
    if (reviewer.organisationId === p.organisationId) {
      throw new HttpError(403, "A reviewer may not score an application from their own organisation");
    }
    if (p.status !== "in-review") {
      throw new HttpError(409, `Only an application under review can be scored; this one is ${p.status}`);
    }
    const existing = await db.select().from(reviews).where(eq(reviews.proposalId, p.id));
    if (existing.some((r) => r.reviewerId === user)) {
      throw new HttpError(409, "You have already scored this application");
    }
    if (existing.length >= MAX_REVIEWS) {
      throw new HttpError(409, `This application already has its ${MAX_REVIEWS} scores`);
    }
    const [r] = await db
      .insert(reviews)
      .values({ id: randomUUID(), proposalId: p.id, score: body.score, comments: body.comments ?? null, reviewerId: user })
      .returning();
    res.status(201).json(reviewJson(r));
  });

  router.get("/:id", async (req, res) => {
    res.json(reviewJson(await find(req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    const user = requireUser(req);
    const r = await find(req.params.id);
    if (r.reviewerId !== user) throw new HttpError(403, "Only the reviewer who gave this score may change it");
    await assertOpen(r.proposalId);
    const body = parseBody(reviewUpdate, req.body);
    const set: Partial<typeof reviews.$inferInsert> = {};
    if (body.score !== undefined) set.score = body.score;
    if (body.comments !== undefined) set.comments = body.comments;
    let updated = r;
    if (Object.keys(set).length > 0) {
      [updated] = await db.update(reviews).set(set).where(eq(reviews.id, r.id)).returning();
    }
    res.json(reviewJson(updated));
  });

  router.delete("/:id", async (req, res) => {
    const user = requireUser(req);
    const r = await find(req.params.id);
    if (r.reviewerId !== user) throw new HttpError(403, "Only the reviewer who gave this score may take it back");
    await assertOpen(r.proposalId);
    await db.delete(reviews).where(eq(reviews.id, r.id));
    res.status(204).end();
  });

  return router;
}
