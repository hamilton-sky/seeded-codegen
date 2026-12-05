import { randomUUID } from "node:crypto";
import { Router, type Request } from "express";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { organisations, proposals, reviews } from "../db/schema.ts";
import {
  FUNDING_THRESHOLD,
  PROPOSAL_MOVES,
  PROPOSAL_STATUSES,
  REQUIRED_REVIEWS,
  proposalCreate,
  proposalUpdate,
  type Proposal,
  type ProposalMove,
  type ProposalStatus,
} from "../shared/proposals.ts";
import {
  HttpError,
  badRequest,
  conflict,
  notFound,
  param,
  parseBody,
  requireChair,
  requireUser,
  serial,
} from "./http.ts";
import { getProposal, loadProposals } from "./proposalData.ts";
import { reviewColumns } from "./reviews.ts";

function queryString(req: Request, name: string): string | undefined {
  const v = req.query[name];
  if (v === undefined) return undefined;
  const s = Array.isArray(v) ? String(v[0]) : String(v);
  return s.trim() === "" ? undefined : s.trim();
}

function queryNumber(req: Request, name: string): number | undefined {
  const s = queryString(req, name);
  if (s === undefined) return undefined;
  const n = Number(s);
  if (!Number.isFinite(n)) throw badRequest(`${name} must be a number`);
  return n;
}

function queryInt(req: Request, name: string, def: number, max: number): number {
  const n = queryNumber(req, name);
  if (n === undefined) return def;
  if (!Number.isInteger(n) || n < 0 || n > max) throw badRequest(`${name} must be a whole number from 0 to ${max}`);
  return n;
}

export function filterProposals(all: Proposal[], req: Request): Proposal[] {
  const q = queryString(req, "q");
  const status = queryString(req, "status");
  const organisationId = queryString(req, "organisationId");
  const amountMin = queryNumber(req, "amountRequested.gte");
  const amountMax = queryNumber(req, "amountRequested.lte");
  const scoreMin = queryNumber(req, "averageScore.gte");
  const statuses = status?.split(",").map((s) => s.trim()).filter(Boolean);
  for (const s of statuses ?? [])
    if (!PROPOSAL_STATUSES.includes(s as ProposalStatus))
      throw badRequest(`status must be one of ${PROPOSAL_STATUSES.join(", ")}`);
  const words = q?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
  return all.filter((p) => {
    if (statuses && !statuses.includes(p.status)) return false;
    if (organisationId && p.organisationId !== organisationId) return false;
    if (amountMin !== undefined && p.amountRequested < amountMin) return false;
    if (amountMax !== undefined && p.amountRequested > amountMax) return false;
    if (scoreMin !== undefined && (p.averageScore === null || p.averageScore < scoreMin)) return false;
    if (words.length) {
      const hay = `${p.title}\n${p.summary}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

export function proposalsRouter(db: Db): Router {
  const r = Router();

  async function checkOrganisation(id: string) {
    const [o] = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.id, id));
    if (!o) throw badRequest(`Organisation ${id} does not exist`);
  }

  function requireApplicant(req: Request, p: Proposal): string {
    const userId = requireUser(req);
    if (p.applicantId !== userId) throw new HttpError(403, "Only the applicant may do this");
    return userId;
  }

  r.get("/", async (req, res) => {
    const limit = queryInt(req, "limit", 10, 1000);
    const offset = queryInt(req, "offset", 0, Number.MAX_SAFE_INTEGER);
    const matched = filterProposals(await loadProposals(db), req);
    res.json({ items: matched.slice(offset, offset + limit), total: matched.length });
  });

  r.get("/:id", async (req, res) => {
    res.json(await getProposal(db, param(req, "id")));
  });

  r.get("/:id/reviews", async (req, res) => {
    const id = param(req, "id");
    await getProposal(db, id);
    res.json(await db.select(reviewColumns).from(reviews).where(eq(reviews.proposalId, id)).orderBy(asc(reviews.seq)));
  });

  r.post("/", async (req, res) => {
    const userId = requireUser(req);
    const body = parseBody(proposalCreate, req.body);
    await checkOrganisation(body.organisationId);
    const id = randomUUID();
    await db.insert(proposals).values({
      id,
      organisationId: body.organisationId,
      title: body.title,
      summary: body.summary,
      amountCents: Math.round(body.amountRequested * 100),
      status: "draft",
      applicantId: userId,
    });
    res.status(201).json(await getProposal(db, id));
  });

  r.patch("/:id", async (req, res) => {
    const id = param(req, "id");
    requireUser(req);
    const row = await serial(async () => {
      const current = await getProposal(db, id);
      requireApplicant(req, current);
      const body = parseBody(proposalUpdate, req.body);
      if (current.status !== "draft") throw conflict(`Only a draft can be changed; this application is ${current.status}`);
      if (body.organisationId !== undefined) await checkOrganisation(body.organisationId);
      const values: Partial<typeof proposals.$inferInsert> = { updatedAt: new Date() };
      if (body.organisationId !== undefined) values.organisationId = body.organisationId;
      if (body.title !== undefined) values.title = body.title;
      if (body.summary !== undefined) values.summary = body.summary;
      if (body.amountRequested !== undefined) values.amountCents = Math.round(body.amountRequested * 100);
      await db.update(proposals).set(values).where(eq(proposals.id, id));
      return getProposal(db, id);
    });
    res.json(row);
  });

  r.delete("/:id", async (req, res) => {
    const id = param(req, "id");
    requireUser(req);
    await serial(async () => {
      const current = await getProposal(db, id);
      requireApplicant(req, current);
      if (current.status !== "draft") throw conflict(`Only a draft can be deleted; this application is ${current.status}`);
      await db.delete(proposals).where(eq(proposals.id, id));
    });
    res.status(204).end();
  });

  r.post("/:id/:move", async (req, res) => {
    const id = param(req, "id");
    const move = param(req, "move") as ProposalMove;
    if (!PROPOSAL_MOVES.includes(move)) throw notFound(`Unknown move ${move}`);
    requireUser(req);
    const row = await serial(async () => {
      const p = await getProposal(db, id);
      let next: ProposalStatus;
      switch (move) {
        case "submit":
          requireApplicant(req, p);
          if (p.status !== "draft") throw conflict(`Only a draft can be submitted; this application is ${p.status}`);
          next = "submitted";
          break;
        case "withdraw":
          requireApplicant(req, p);
          if (p.status !== "draft" && p.status !== "submitted")
            throw conflict(`Only an application not yet under review can be withdrawn; this one is ${p.status}`);
          next = "withdrawn";
          break;
        case "review":
          requireChair(req);
          if (p.status !== "submitted") throw conflict(`Only a submitted application can be sent for review; this one is ${p.status}`);
          next = "in-review";
          break;
        case "fund":
        case "decline":
          requireChair(req);
          if (p.status !== "in-review") throw conflict(`Only an application under review can be decided; this one is ${p.status}`);
          if (p.reviewCount < REQUIRED_REVIEWS)
            throw conflict(`An application needs ${REQUIRED_REVIEWS} scores before it is decided; it has ${p.reviewCount}`);
          if (move === "fund" && (p.averageScore ?? 0) < FUNDING_THRESHOLD)
            throw conflict(`An application is funded only with an average of at least ${FUNDING_THRESHOLD}; this one has ${p.averageScore}`);
          next = move === "fund" ? "funded" : "declined";
          break;
      }
      await db.update(proposals).set({ status: next, updatedAt: new Date() }).where(eq(proposals.id, id));
      return getProposal(db, id);
    });
    res.json(row);
  });

  return r;
}
