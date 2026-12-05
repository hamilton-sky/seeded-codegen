import { count, eq, inArray, sum } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { proposals, reviews } from "../db/schema.ts";
import { HttpError } from "./http.ts";

export type ProposalRow = typeof proposals.$inferSelect;
export type ReviewRow = typeof reviews.$inferSelect;
export type Agg = { n: number; total: number };

export async function reviewAggs(db: Db, ids?: string[]): Promise<Map<string, Agg>> {
  const rows = await db
    .select({ id: reviews.proposalId, n: count(), total: sum(reviews.score) })
    .from(reviews)
    .where(ids ? inArray(reviews.proposalId, ids) : undefined)
    .groupBy(reviews.proposalId);
  return new Map(rows.map((r) => [r.id, { n: Number(r.n), total: Number(r.total ?? 0) }]));
}

export function proposalJson(p: ProposalRow, agg: Agg | undefined) {
  const n = agg?.n ?? 0;
  const total = agg?.total ?? 0;
  return {
    id: p.id,
    organisationId: p.organisationId,
    title: p.title,
    summary: p.summary,
    amountRequested: p.amountCents / 100,
    status: p.status,
    applicantId: p.applicantId,
    reviewCount: n,
    averageScore: n ? Math.round((total / n) * 100) / 100 : null,
  };
}

export function reviewJson(r: ReviewRow) {
  return {
    id: r.id,
    proposalId: r.proposalId,
    score: r.score,
    comments: r.comments ?? null,
    reviewerId: r.reviewerId,
  };
}

export async function loadProposal(db: Db, id: string): Promise<ProposalRow> {
  const [p] = await db.select().from(proposals).where(eq(proposals.id, id));
  if (!p) throw new HttpError(404, "Application not found");
  return p;
}

export async function proposalOut(db: Db, p: ProposalRow) {
  const aggs = await reviewAggs(db, [p.id]);
  return proposalJson(p, aggs.get(p.id));
}
