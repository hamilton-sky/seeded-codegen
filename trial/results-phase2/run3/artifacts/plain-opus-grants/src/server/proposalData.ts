import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { proposals, reviews } from "../db/schema.ts";
import type { Proposal, ProposalStatus } from "../shared/proposals.ts";
import { notFound } from "./http.ts";

/** Loads applications with their review count and average score. */
export async function loadProposals(db: Db, id?: string): Promise<Proposal[]> {
  const q = db
    .select({
      p: proposals,
      reviewCount: sql<number>`count(${reviews.id})::int`,
      avg: sql<number | null>`avg(${reviews.score})::float8`,
    })
    .from(proposals)
    .leftJoin(reviews, eq(reviews.proposalId, proposals.id))
    .groupBy(proposals.id)
    .$dynamic();
  if (id) q.where(eq(proposals.id, id));
  const rows = await q.orderBy(asc(proposals.seq));
  return rows.map(({ p, reviewCount, avg }) => ({
    id: p.id,
    organisationId: p.organisationId,
    title: p.title,
    summary: p.summary,
    amountRequested: Number(p.amountCents) / 100,
    status: p.status as ProposalStatus,
    applicantId: p.applicantId,
    reviewCount: Number(reviewCount),
    averageScore: avg === null || reviewCount === 0 ? null : Math.round(Number(avg) * 100) / 100,
  }));
}

export async function getProposal(db: Db, id: string): Promise<Proposal> {
  const [row] = await loadProposals(db, id);
  if (!row) throw notFound(`Application ${id} not found`);
  return row;
}
