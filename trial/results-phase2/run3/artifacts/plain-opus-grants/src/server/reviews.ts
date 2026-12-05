import { randomUUID } from "node:crypto";
import { Router, type Request } from "express";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { reviewers, reviews } from "../db/schema.ts";
import { REQUIRED_REVIEWS } from "../shared/proposals.ts";
import { reviewCreate, reviewUpdate, type Review } from "../shared/reviews.ts";
import {
  HttpError,
  badRequest,
  conflict,
  isUniqueViolation,
  notFound,
  param,
  parseBody,
  requireUser,
  serial,
} from "./http.ts";
import { loadProposals } from "./proposalData.ts";

export const reviewColumns = {
  id: reviews.id,
  proposalId: reviews.proposalId,
  score: reviews.score,
  comments: reviews.comments,
  reviewerId: reviews.reviewerId,
};

export function reviewsRouter(db: Db): Router {
  const r = Router();

  async function getOne(id: string): Promise<Review> {
    const [row] = await db.select(reviewColumns).from(reviews).where(eq(reviews.id, id));
    if (!row) throw notFound(`Review ${id} not found`);
    return row;
  }

  async function requireOwner(req: Request, review: Review) {
    const userId = requireUser(req);
    if (review.reviewerId !== userId) throw new HttpError(403, "Only the reviewer who gave this score may change it");
    const [p] = await loadProposals(db, review.proposalId);
    if (!p || p.status !== "in-review")
      throw conflict(`Scores can only change while the application is under review; it is ${p?.status ?? "gone"}`);
  }

  r.get("/", async (req, res) => {
    const proposalId = typeof req.query.proposalId === "string" ? req.query.proposalId : undefined;
    const q = db.select(reviewColumns).from(reviews).$dynamic();
    if (proposalId) q.where(eq(reviews.proposalId, proposalId));
    res.json(await q.orderBy(asc(reviews.seq)));
  });

  r.get("/:id", async (req, res) => {
    res.json(await getOne(param(req, "id")));
  });

  r.post("/", async (req, res) => {
    const userId = requireUser(req);
    const body = parseBody(reviewCreate, req.body);
    const row = await serial(async () => {
      const [p] = await loadProposals(db, body.proposalId);
      if (!p) throw badRequest(`Application ${body.proposalId} does not exist`);
      const [reviewer] = await db
        .select()
        .from(reviewers)
        .where(sql`lower(${reviewers.userName}) = lower(${userId})`);
      if (!reviewer) throw new HttpError(403, "Only reviewers on the panel's list may score applications");
      if (reviewer.organisationId === p.organisationId)
        throw new HttpError(403, "A reviewer may not score an application from their own organisation");
      if (p.status !== "in-review") throw conflict(`Only an application under review can be scored; this one is ${p.status}`);
      const [mine] = await db
        .select({ id: reviews.id })
        .from(reviews)
        .where(and(eq(reviews.proposalId, p.id), eq(reviews.reviewerId, userId)));
      if (mine) throw conflict("You have already scored this application");
      if (p.reviewCount >= REQUIRED_REVIEWS) throw conflict(`This application already has ${REQUIRED_REVIEWS} scores`);
      const id = randomUUID();
      try {
        await db.insert(reviews).values({ id, proposalId: p.id, reviewerId: userId, score: body.score, comments: body.comments ?? null });
      } catch (e) {
        if (isUniqueViolation(e)) throw conflict("You have already scored this application");
        throw e;
      }
      return getOne(id);
    });
    res.status(201).json(row);
  });

  r.patch("/:id", async (req, res) => {
    const id = param(req, "id");
    requireUser(req);
    const row = await serial(async () => {
      const current = await getOne(id);
      await requireOwner(req, current);
      const body = parseBody(reviewUpdate, req.body);
      const values: Partial<typeof reviews.$inferInsert> = {};
      if (body.score !== undefined) values.score = body.score;
      if (body.comments !== undefined) values.comments = body.comments;
      if (Object.keys(values).length) await db.update(reviews).set(values).where(eq(reviews.id, id));
      return getOne(id);
    });
    res.json(row);
  });

  r.delete("/:id", async (req, res) => {
    const id = param(req, "id");
    requireUser(req);
    await serial(async () => {
      const current = await getOne(id);
      await requireOwner(req, current);
      await db.delete(reviews).where(eq(reviews.id, id));
    });
    res.status(204).end();
  });

  return r;
}
