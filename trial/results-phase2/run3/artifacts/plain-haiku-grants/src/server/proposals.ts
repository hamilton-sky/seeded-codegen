import { Router, type Request } from "express";
import { and, count, eq, gte, ilike, lte, or, sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { proposals, reviews } from "../db/schema.ts";
import { proposalInput, proposalQuery } from "../shared/proposal.ts";
import { HttpError, parseWith, requireUser } from "./http.ts";
import { assertOrganisation } from "./organisations.ts";

type ProposalQuery = z.output<typeof proposalQuery>;

// Average of the scores, rounded to two decimals; null when there are none.
const averageNumeric = sql`(select round(avg(${reviews.score})::numeric, 2) from ${reviews} where ${reviews.proposalId} = ${proposals.id})`;

const columns = {
  id: proposals.id,
  organisationId: proposals.organisationId,
  title: proposals.title,
  summary: proposals.summary,
  amountCents: proposals.amountCents,
  status: proposals.status,
  applicantId: proposals.applicantId,
  reviewCount: sql<number>`(select count(*)::int from ${reviews} where ${reviews.proposalId} = ${proposals.id})`,
  averageScore: sql<number | null>`${averageNumeric}::float8`,
};

export type ProposalRow = {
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

export function toProposal(row: ProposalRow) {
  return {
    id: row.id,
    organisationId: row.organisationId,
    title: row.title,
    summary: row.summary,
    amountRequested: row.amountCents / 100,
    status: row.status,
    applicantId: row.applicantId,
    reviewCount: Number(row.reviewCount),
    averageScore: row.averageScore === null ? null : Number(row.averageScore),
  };
}

export async function loadProposal(db: Db, id: string): Promise<ProposalRow | undefined> {
  const [row] = await db.select(columns).from(proposals).where(eq(proposals.id, id));
  return row;
}

export async function findProposal(db: Db, id: string): Promise<ProposalRow> {
  const row = await loadProposal(db, id);
  if (!row) throw new HttpError(404, "Application not found");
  return row;
}

function cleanQuery(query: Request["query"]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === "string" && value !== "") out[key] = value;
  }
  return out;
}

function conditionsFor(query: ProposalQuery): (SQL | undefined)[] {
  const list: (SQL | undefined)[] = [];
  for (const word of (query.q ?? "").split(/\s+/).filter(Boolean)) {
    const pattern = `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    list.push(or(ilike(proposals.title, pattern), ilike(proposals.summary, pattern)));
  }
  if (query.status) list.push(eq(proposals.status, query.status));
  if (query.organisationId) list.push(eq(proposals.organisationId, query.organisationId));
  const min = query["amountRequested.gte"];
  const max = query["amountRequested.lte"];
  if (min !== undefined) list.push(gte(proposals.amountCents, Math.round(min * 100)));
  if (max !== undefined) list.push(lte(proposals.amountCents, Math.round(max * 100)));
  const lowestAverage = query["averageScore.gte"];
  if (lowestAverage !== undefined) list.push(sql`${averageNumeric} >= ${lowestAverage}`);
  return list;
}

function requireChair(req: Request): void {
  requireUser(req);
  if (req.get("x-user-role")?.trim() !== "chair") throw new HttpError(403, "Only the chair can do this");
}

export function proposalsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const query = parseWith(proposalQuery, cleanQuery(req.query));
    const where = and(...conditionsFor(query));
    const [{ total }] = await db.select({ total: count() }).from(proposals).where(where);
    const rows = await db
      .select(columns)
      .from(proposals)
      .where(where)
      .orderBy(proposals.seq)
      .limit(query.limit ?? 10)
      .offset(query.offset ?? 0);
    res.json({ items: rows.map(toProposal), total: Number(total) });
  });

  router.get("/:id", async (req, res) => {
    res.json(toProposal(await findProposal(db, req.params.id)));
  });

  router.post("/", async (req, res) => {
    const user = requireUser(req);
    const input = parseWith(proposalInput, req.body ?? {});
    await assertOrganisation(db, input.organisationId);
    const id = randomUUID();
    await db.insert(proposals).values({
      id,
      organisationId: input.organisationId,
      title: input.title,
      summary: input.summary,
      amountCents: Math.round(input.amountRequested * 100),
      status: "draft",
      applicantId: user,
    });
    res.status(201).json(toProposal(await findProposal(db, id)));
  });

  router.patch("/:id", async (req, res) => {
    const user = requireUser(req);
    const existing = await findProposal(db, req.params.id);
    if (existing.applicantId !== user) throw new HttpError(403, "Only the applicant can change this application");
    const input = parseWith(proposalInput.partial(), req.body ?? {});
    if (existing.status !== "draft") throw new HttpError(409, "Only a draft can be changed");
    if (input.organisationId !== undefined) await assertOrganisation(db, input.organisationId);
    const changes: Partial<typeof proposals.$inferInsert> = {};
    if (input.organisationId !== undefined) changes.organisationId = input.organisationId;
    if (input.title !== undefined) changes.title = input.title;
    if (input.summary !== undefined) changes.summary = input.summary;
    if (input.amountRequested !== undefined) changes.amountCents = Math.round(input.amountRequested * 100);
    if (Object.keys(changes).length > 0) {
      await db.update(proposals).set(changes).where(eq(proposals.id, existing.id));
    }
    res.json(toProposal(await findProposal(db, existing.id)));
  });

  router.delete("/:id", async (req, res) => {
    const user = requireUser(req);
    const existing = await findProposal(db, req.params.id);
    if (existing.applicantId !== user) throw new HttpError(403, "Only the applicant can delete this application");
    if (existing.status !== "draft") throw new HttpError(409, "Only a draft can be deleted");
    await db.delete(proposals).where(eq(proposals.id, existing.id));
    res.status(204).end();
  });

  router.get("/:id/reviews", async (req, res) => {
    const existing = await findProposal(db, req.params.id);
    const rows = await db
      .select({
        id: reviews.id,
        proposalId: reviews.proposalId,
        score: reviews.score,
        comments: reviews.comments,
        reviewerId: reviews.reviewerId,
      })
      .from(reviews)
      .where(eq(reviews.proposalId, existing.id))
      .orderBy(reviews.seq);
    res.json(rows.map((r) => ({ ...r, comments: r.comments ?? null })));
  });

  // Moves: each answers with the application as it now stands.
  router.post("/:id/submit", async (req, res) => {
    const user = requireUser(req);
    const p = await findProposal(db, req.params.id);
    if (p.applicantId !== user) throw new HttpError(403, "Only the applicant can submit this application");
    if (p.status !== "draft") throw new HttpError(409, "Only a draft can be submitted");
    await db.update(proposals).set({ status: "submitted" }).where(eq(proposals.id, p.id));
    res.json(toProposal(await findProposal(db, p.id)));
  });

  router.post("/:id/review", async (req, res) => {
    requireChair(req);
    const p = await findProposal(db, req.params.id);
    if (p.status !== "submitted") throw new HttpError(409, "Only a submitted application can be sent for review");
    await db.update(proposals).set({ status: "in-review" }).where(eq(proposals.id, p.id));
    res.json(toProposal(await findProposal(db, p.id)));
  });

  router.post("/:id/fund", async (req, res) => {
    requireChair(req);
    const p = await findProposal(db, req.params.id);
    if (p.status !== "in-review") throw new HttpError(409, "Only an application under review can be funded");
    if (p.reviewCount < 3) throw new HttpError(409, "An application needs three scores before it is decided");
    if (p.averageScore === null || Number(p.averageScore) < 7) {
      throw new HttpError(409, "Only an application with an average score of at least 7 can be funded");
    }
    await db.update(proposals).set({ status: "funded" }).where(eq(proposals.id, p.id));
    res.json(toProposal(await findProposal(db, p.id)));
  });

  router.post("/:id/decline", async (req, res) => {
    requireChair(req);
    const p = await findProposal(db, req.params.id);
    if (p.status !== "in-review") throw new HttpError(409, "Only an application under review can be declined");
    if (p.reviewCount < 3) throw new HttpError(409, "An application needs three scores before it is decided");
    await db.update(proposals).set({ status: "declined" }).where(eq(proposals.id, p.id));
    res.json(toProposal(await findProposal(db, p.id)));
  });

  router.post("/:id/withdraw", async (req, res) => {
    const user = requireUser(req);
    const p = await findProposal(db, req.params.id);
    if (p.applicantId !== user) throw new HttpError(403, "Only the applicant can withdraw this application");
    if (p.status !== "draft" && p.status !== "submitted") {
      throw new HttpError(409, "An application can only be withdrawn before review starts");
    }
    await db.update(proposals).set({ status: "withdrawn" }).where(eq(proposals.id, p.id));
    res.json(toProposal(await findProposal(db, p.id)));
  });

  return router;
}
