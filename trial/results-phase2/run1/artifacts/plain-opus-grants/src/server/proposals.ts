import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { Request } from "express";
import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { organisations, proposals, reviews } from "../db/schema.ts";
import {
  FUNDING_THRESHOLD,
  REVIEWS_NEEDED,
  proposalCreateSchema,
  proposalMoves,
  proposalPatchSchema,
  proposalStatuses,
} from "../shared/proposal.ts";
import type { Proposal, ProposalMove, ProposalStatus } from "../shared/proposal.ts";
import {
  HttpError,
  currentUser,
  parseBody,
  queryNumber,
  queryString,
  requireChair,
  requireUser,
  serial,
} from "./http.ts";
import { reviewColumns } from "./reviews.ts";

const reviewCountExpr = sql<number>`(select count(*)::int from ${reviews} where ${reviews.proposalId} = ${proposals.id})`;
const averageScoreExpr = sql<
  number | null
>`(select round(avg(${reviews.score})::numeric, 2)::float8 from ${reviews} where ${reviews.proposalId} = ${proposals.id})`;

const columns = {
  id: proposals.id,
  organisationId: proposals.organisationId,
  title: proposals.title,
  summary: proposals.summary,
  amountCents: proposals.amountCents,
  status: proposals.status,
  applicantId: proposals.applicantId,
  reviewCount: reviewCountExpr,
  averageScore: averageScoreExpr,
};

type Row = {
  id: string;
  organisationId: string;
  title: string;
  summary: string;
  amountCents: number;
  status: string;
  applicantId: string;
  reviewCount: number;
  averageScore: number | null;
};

function toJson(row: Row): Proposal {
  return {
    id: row.id,
    organisationId: row.organisationId,
    title: row.title,
    summary: row.summary,
    amountRequested: Number(row.amountCents) / 100,
    status: row.status as ProposalStatus,
    applicantId: row.applicantId,
    reviewCount: Number(row.reviewCount),
    averageScore: row.averageScore === null ? null : Number(row.averageScore),
  };
}

function escapeLike(word: string): string {
  return word.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function listFilters(req: Request): SQL | undefined {
  const conditions: SQL[] = [];
  const q = queryString(req.query.q);
  if (q) {
    for (const word of q.split(/\s+/).filter(Boolean)) {
      const pattern = `%${escapeLike(word)}%`;
      const match = or(ilike(proposals.title, pattern), ilike(proposals.summary, pattern));
      if (match) conditions.push(match);
    }
  }
  const status = queryString(req.query.status);
  if (status && status.trim()) {
    const wanted = status.split(",").map((s) => s.trim()).filter(Boolean);
    for (const s of wanted) {
      if (!(proposalStatuses as readonly string[]).includes(s)) {
        throw new HttpError(400, `status must be one of ${proposalStatuses.join(", ")}`);
      }
    }
    conditions.push(wanted.length === 1 ? eq(proposals.status, wanted[0]!) : inArray(proposals.status, wanted));
  }
  const organisationId = queryString(req.query.organisationId);
  if (organisationId && organisationId.trim()) conditions.push(eq(proposals.organisationId, organisationId.trim()));
  const min = queryNumber(req.query["amountRequested.gte"], "amountRequested.gte");
  if (min !== undefined) conditions.push(gte(proposals.amountCents, Math.ceil(min * 100 - 1e-6)));
  const max = queryNumber(req.query["amountRequested.lte"], "amountRequested.lte");
  if (max !== undefined) conditions.push(lte(proposals.amountCents, Math.floor(max * 100 + 1e-6)));
  const score = queryNumber(req.query["averageScore.gte"], "averageScore.gte");
  if (score !== undefined) conditions.push(sql`${averageScoreExpr} >= ${score}`);
  return conditions.length > 0 ? and(...conditions) : undefined;
}

function pageParam(value: unknown, name: string, fallback: number, max: number): number {
  const n = queryNumber(value, name);
  if (n === undefined) return fallback;
  if (!Number.isInteger(n) || n < 0 || n > max) throw new HttpError(400, `${name} must be a whole number from 0 to ${max}`);
  return n;
}

export function proposalsRouter(db: Db) {
  const router = Router();

  async function find(id: string): Promise<Proposal> {
    const rows = await db.select(columns).from(proposals).where(eq(proposals.id, id));
    const row = rows[0];
    if (!row) throw new HttpError(404, "Application not found");
    return toJson(row);
  }

  async function assertOrganisation(id: string) {
    const rows = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.id, id));
    if (rows.length === 0) throw new HttpError(400, "Unknown organisation");
  }

  async function setStatus(id: string, status: ProposalStatus) {
    await db.update(proposals).set({ status, updatedAt: new Date() }).where(eq(proposals.id, id));
  }

  router.get("/", async (req, res) => {
    const where = listFilters(req);
    const limit = pageParam(req.query.limit, "limit", 10, 1000);
    const offset = pageParam(req.query.offset, "offset", 0, Number.MAX_SAFE_INTEGER);
    const rows = await db
      .select(columns)
      .from(proposals)
      .where(where)
      .orderBy(desc(proposals.createdAt), asc(proposals.id))
      .limit(limit)
      .offset(offset);
    const totals = await db.select({ n: sql<number>`count(*)::int` }).from(proposals).where(where);
    res.json({ items: rows.map(toJson), total: Number(totals[0]?.n ?? 0) });
  });

  router.post("/", async (req, res) => {
    const applicantId = requireUser(req);
    const input = parseBody(proposalCreateSchema, req.body);
    const created = await serial(async () => {
      await assertOrganisation(input.organisationId);
      const id = randomUUID();
      await db.insert(proposals).values({
        id,
        organisationId: input.organisationId,
        title: input.title,
        summary: input.summary,
        amountCents: Math.round(input.amountRequested * 100),
        status: "draft",
        applicantId,
      });
      return find(id);
    });
    res.status(201).json(created);
  });

  router.get("/:id", async (req, res) => {
    res.json(await find(req.params.id));
  });

  router.get("/:id/reviews", async (req, res) => {
    await find(req.params.id);
    const rows = await db
      .select(reviewColumns)
      .from(reviews)
      .where(eq(reviews.proposalId, req.params.id))
      .orderBy(asc(reviews.createdAt), asc(reviews.id));
    res.json(rows);
  });

  router.patch("/:id", async (req, res) => {
    const user = requireUser(req);
    const updated = await serial(async () => {
      const current = await find(req.params.id);
      if (current.applicantId !== user) throw new HttpError(403, "Only the applicant may change this application");
      const input = parseBody(proposalPatchSchema, req.body);
      if (input.organisationId !== undefined) await assertOrganisation(input.organisationId);
      if (current.status !== "draft") throw new HttpError(409, "Only a draft application can be changed");
      const changes: {
        organisationId?: string;
        title?: string;
        summary?: string;
        amountCents?: number;
        updatedAt: Date;
      } = { updatedAt: new Date() };
      if (input.organisationId !== undefined) changes.organisationId = input.organisationId;
      if (input.title !== undefined) changes.title = input.title;
      if (input.summary !== undefined) changes.summary = input.summary;
      if (input.amountRequested !== undefined) changes.amountCents = Math.round(input.amountRequested * 100);
      await db.update(proposals).set(changes).where(eq(proposals.id, current.id));
      return find(current.id);
    });
    res.json(updated);
  });

  router.delete("/:id", async (req, res) => {
    const user = requireUser(req);
    await serial(async () => {
      const current = await find(req.params.id);
      if (current.applicantId !== user) throw new HttpError(403, "Only the applicant may delete this application");
      if (current.status !== "draft") throw new HttpError(409, "Only a draft application can be deleted");
      await db.delete(proposals).where(eq(proposals.id, current.id));
    });
    res.status(204).end();
  });

  router.post("/:id/:move", async (req, res) => {
    const move = req.params.move as ProposalMove;
    if (!(proposalMoves as readonly string[]).includes(move)) throw new HttpError(404, "Not found");
    const user = requireUser(req);
    const isChair = currentUser(req).role === "chair";
    const result = await serial(async () => {
      const current = await find(req.params.id);
      switch (move) {
        case "submit": {
          if (current.applicantId !== user) throw new HttpError(403, "Only the applicant may submit this application");
          if (current.status !== "draft") throw new HttpError(409, `An application that is ${current.status} can't be submitted`);
          await setStatus(current.id, "submitted");
          break;
        }
        case "withdraw": {
          if (current.applicantId !== user) throw new HttpError(403, "Only the applicant may withdraw this application");
          if (current.status !== "draft" && current.status !== "submitted") {
            throw new HttpError(409, `An application that is ${current.status} can't be withdrawn`);
          }
          await setStatus(current.id, "withdrawn");
          break;
        }
        case "review": {
          if (!isChair) throw new HttpError(403, "Only the panel chair sends an application for review");
          if (current.status !== "submitted") {
            throw new HttpError(409, `Only a submitted application can be sent for review (this one is ${current.status})`);
          }
          await setStatus(current.id, "in-review");
          break;
        }
        case "fund":
        case "decline": {
          if (!isChair) throw new HttpError(403, "Only the panel chair funds or declines an application");
          if (current.status !== "in-review") {
            throw new HttpError(409, `Only an application under review can be decided (this one is ${current.status})`);
          }
          if (current.reviewCount < REVIEWS_NEEDED) {
            throw new HttpError(409, `An application needs ${REVIEWS_NEEDED} scores before it is decided`);
          }
          if (move === "fund") {
            const avg = await db
              .select({ avg: sql<number>`avg(${reviews.score})::float8` })
              .from(reviews)
              .where(eq(reviews.proposalId, current.id));
            const average = Number(avg[0]?.avg ?? 0);
            if (average < FUNDING_THRESHOLD) {
              throw new HttpError(409, `Only an application averaging at least ${FUNDING_THRESHOLD} can be funded`);
            }
          }
          await setStatus(current.id, move === "fund" ? "funded" : "declined");
          break;
        }
      }
      return find(current.id);
    });
    res.json(result);
  });

  return router;
}
