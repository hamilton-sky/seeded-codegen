import { Router, type NextFunction, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import * as s from "../db/schema.ts";
import {
  PROPOSAL_MOVES,
  PROPOSAL_STATUSES,
  proposalCreate,
  proposalUpdate,
  type ProposalMove,
  type ProposalStatus,
} from "../shared/proposals.ts";
import { fail, parseBody, requireChair, requireUser } from "./http.ts";
import {
  PASS_MARK,
  SCORES_NEEDED,
  findProposal,
  organisationExists,
  proposalViews,
  type ProposalRow,
} from "./domain.ts";

const CHAIR_MOVES: readonly ProposalMove[] = ["review", "fund", "decline"];

function isMove(value: string): value is ProposalMove {
  return (PROPOSAL_MOVES as readonly string[]).includes(value);
}

function queryText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function queryNumber(value: unknown, name: string): number | undefined {
  const text = queryText(value);
  if (text === undefined) return undefined;
  const n = Number(text);
  if (!Number.isFinite(n)) fail(400, `${name}: must be a number`);
  return n;
}

function queryInt(value: unknown, name: string, fallback: number, min: number, max: number): number {
  const n = queryNumber(value, name);
  if (n === undefined) return fallback;
  if (!Number.isInteger(n) || n < min || n > max) fail(400, `${name}: must be a whole number from ${min} to ${max}`);
  return n;
}

export function proposalsRouter(db: Db): Router {
  const router = Router();

  // Search and filters: q, status, organisationId, amountRequested.gte/.lte, averageScore.gte.
  router.get("/", async (req: Request, res: Response) => {
    const query = req.query;
    const limit = queryInt(query.limit, "limit", 10, 1, 100);
    const offset = queryInt(query.offset, "offset", 0, 0, Number.MAX_SAFE_INTEGER);
    const words = (queryText(query.q) ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const status = queryText(query.status);
    if (status !== undefined && !(PROPOSAL_STATUSES as readonly string[]).includes(status)) {
      fail(400, "status: unknown status");
    }
    const organisationId = queryText(query.organisationId);
    const amountMin = queryNumber(query["amountRequested.gte"], "amountRequested.gte");
    const amountMax = queryNumber(query["amountRequested.lte"], "amountRequested.lte");
    const scoreMin = queryNumber(query["averageScore.gte"], "averageScore.gte");

    const rows = await db.select().from(s.proposals).orderBy(desc(s.proposals.createdAt));
    const all = await proposalViews(db, rows);
    const matching = all.filter((p) => {
      if (status !== undefined && p.status !== status) return false;
      if (organisationId !== undefined && p.organisationId !== organisationId) return false;
      if (amountMin !== undefined && p.amountRequested < amountMin) return false;
      if (amountMax !== undefined && p.amountRequested > amountMax) return false;
      if (scoreMin !== undefined && (p.averageScore === null || p.averageScore < scoreMin)) return false;
      const haystack = (p.title + "\n" + p.summary).toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
    res.json({ items: matching.slice(offset, offset + limit), total: matching.length });
  });

  router.post("/", async (req, res) => {
    const userId = requireUser(req);
    const input = parseBody(proposalCreate, req.body);
    if (!(await organisationExists(db, input.organisationId))) fail(400, "organisationId: unknown organisation");
    const [row] = await db
      .insert(s.proposals)
      .values({
        id: randomUUID(),
        organisationId: input.organisationId,
        title: input.title,
        summary: input.summary,
        amountCents: Math.round(input.amountRequested * 100),
        status: "draft",
        applicantId: userId,
        createdAt: Date.now(),
      })
      .returning();
    res.status(201).json((await proposalViews(db, [row]))[0]);
  });

  router.get("/:id", async (req, res) => {
    const row = await findProposal(db, req.params.id);
    res.json((await proposalViews(db, [row]))[0]);
  });

  router.patch("/:id", async (req, res) => {
    const userId = requireUser(req);
    const input = parseBody(proposalUpdate, req.body);
    const current = await findProposal(db, req.params.id);
    if (current.applicantId !== userId) fail(403, "Only the applicant can change this application");
    if (current.status !== "draft") fail(409, "Only a draft can be changed");
    if (input.organisationId !== undefined && !(await organisationExists(db, input.organisationId))) {
      fail(400, "organisationId: unknown organisation");
    }
    const patch: Partial<typeof s.proposals.$inferInsert> = {};
    if (input.organisationId !== undefined) patch.organisationId = input.organisationId;
    if (input.title !== undefined) patch.title = input.title;
    if (input.summary !== undefined) patch.summary = input.summary;
    if (input.amountRequested !== undefined) patch.amountCents = Math.round(input.amountRequested * 100);
    let row: ProposalRow = current;
    if (Object.keys(patch).length > 0) {
      [row] = await db.update(s.proposals).set(patch).where(eq(s.proposals.id, current.id)).returning();
    }
    res.json((await proposalViews(db, [row]))[0]);
  });

  router.delete("/:id", async (req, res) => {
    const userId = requireUser(req);
    const current = await findProposal(db, req.params.id);
    if (current.applicantId !== userId) fail(403, "Only the applicant can delete this application");
    if (current.status !== "draft") fail(409, "Only a draft can be deleted");
    await db.delete(s.proposals).where(eq(s.proposals.id, current.id));
    res.status(204).end();
  });

  router.get("/:id/reviews", async (req, res) => {
    const proposal = await findProposal(db, req.params.id);
    const rows = await db.select().from(s.reviews).where(eq(s.reviews.proposalId, proposal.id));
    res.json(rows.map((r) => ({
      id: r.id,
      proposalId: r.proposalId,
      score: r.score,
      comments: r.comments ?? null,
      reviewerId: r.reviewerId,
    })));
  });

  // The moves: POST /proposals/<id>/<move>, no body.
  router.post("/:id/:move", async (req: Request, res: Response, next: NextFunction) => {
    const move = String(req.params.move);
    if (!isMove(move)) return next();
    const chairMove = CHAIR_MOVES.includes(move);
    let userId: string | undefined;
    if (chairMove) requireChair(req);
    else userId = requireUser(req);
    const current = await findProposal(db, req.params.id);
    if (!chairMove && current.applicantId !== userId) {
      fail(403, "Only the applicant can do this to the application");
    }
    const view = (await proposalViews(db, [current]))[0];
    let nextStatus: ProposalStatus;
    switch (move) {
      case "submit":
        if (current.status !== "draft") fail(409, "Only a draft can be submitted");
        nextStatus = "submitted";
        break;
      case "withdraw":
        if (current.status !== "draft" && current.status !== "submitted") {
          fail(409, "Only a draft or a submitted application can be withdrawn; review has started");
        }
        nextStatus = "withdrawn";
        break;
      case "review":
        if (current.status !== "submitted") fail(409, "Only a submitted application can be sent for review");
        nextStatus = "in-review";
        break;
      case "fund":
        if (current.status !== "in-review") fail(409, "Only an application under review can be decided");
        if (view.reviewCount < SCORES_NEEDED) fail(409, "An application needs three scores before it can be decided");
        if ((view.averageScore ?? 0) < PASS_MARK) fail(409, "Only an application with an average score of at least 7 can be funded");
        nextStatus = "funded";
        break;
      case "decline":
        if (current.status !== "in-review") fail(409, "Only an application under review can be decided");
        if (view.reviewCount < SCORES_NEEDED) fail(409, "An application needs three scores before it can be decided");
        nextStatus = "declined";
        break;
      default:
        fail(404, "Unknown move");
    }
    const [updated] = await db
      .update(s.proposals)
      .set({ status: nextStatus })
      .where(eq(s.proposals.id, current.id))
      .returning();
    res.json((await proposalViews(db, [updated]))[0]);
  });

  return router;
}
