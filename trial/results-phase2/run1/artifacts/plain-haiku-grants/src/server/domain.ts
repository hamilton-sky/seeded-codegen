import { eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import * as s from "../db/schema.ts";
import { fail } from "./http.ts";

export type OrganisationRow = typeof s.organisations.$inferSelect;
export type ReviewerRow = typeof s.reviewers.$inferSelect;
export type ProposalRow = typeof s.proposals.$inferSelect;
export type ReviewRow = typeof s.reviews.$inferSelect;

/** An application gets exactly this many scores before it can be funded or declined. */
export const SCORES_NEEDED = 3;
/** A funded application needs an average score of at least this. */
export const PASS_MARK = 7;

export async function organisationExists(db: Db, id: string): Promise<boolean> {
  const rows = await db
    .select({ id: s.organisations.id })
    .from(s.organisations)
    .where(eq(s.organisations.id, id))
    .limit(1);
  return rows.length > 0;
}

export async function findOrganisation(db: Db, id: string): Promise<OrganisationRow> {
  const [row] = await db.select().from(s.organisations).where(eq(s.organisations.id, id)).limit(1);
  if (!row) fail(404, "Organisation not found");
  return row;
}

export async function findReviewer(db: Db, id: string): Promise<ReviewerRow> {
  const [row] = await db.select().from(s.reviewers).where(eq(s.reviewers.id, id)).limit(1);
  if (!row) fail(404, "Reviewer not found");
  return row;
}

export async function findProposal(db: Db, id: string): Promise<ProposalRow> {
  const [row] = await db.select().from(s.proposals).where(eq(s.proposals.id, id)).limit(1);
  if (!row) fail(404, "Application not found");
  return row;
}

export async function findReview(db: Db, id: string): Promise<ReviewRow> {
  const [row] = await db.select().from(s.reviews).where(eq(s.reviews.id, id)).limit(1);
  if (!row) fail(404, "Review not found");
  return row;
}

export interface OrganisationView {
  id: string;
  name: string;
  website: string | null;
  proposalCount: number;
}

export async function organisationViews(db: Db, rows: OrganisationRow[]): Promise<OrganisationView[]> {
  const counts = new Map<string, number>();
  const proposals = await db.select({ organisationId: s.proposals.organisationId }).from(s.proposals);
  for (const p of proposals) counts.set(p.organisationId, (counts.get(p.organisationId) ?? 0) + 1);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    website: row.website,
    proposalCount: counts.get(row.id) ?? 0,
  }));
}

export function reviewerView(row: ReviewerRow) {
  return { id: row.id, userName: row.userName, fullName: row.fullName, organisationId: row.organisationId };
}

export interface ProposalView {
  id: string;
  organisationId: string;
  title: string;
  summary: string;
  amountRequested: number;
  status: string;
  applicantId: string;
  reviewCount: number;
  averageScore: number | null;
}

export async function proposalViews(db: Db, rows: ProposalRow[]): Promise<ProposalView[]> {
  if (rows.length === 0) return [];
  const reviews = await db
    .select()
    .from(s.reviews)
    .where(inArray(s.reviews.proposalId, rows.map((r) => r.id)));
  return rows.map((row) => {
    const mine = reviews.filter((v) => v.proposalId === row.id);
    const total = mine.reduce((sum, v) => sum + v.score, 0);
    return {
      id: row.id,
      organisationId: row.organisationId,
      title: row.title,
      summary: row.summary,
      amountRequested: row.amountCents / 100,
      status: row.status,
      applicantId: row.applicantId,
      reviewCount: mine.length,
      averageScore: mine.length ? Math.round((total / mine.length) * 100) / 100 : null,
    };
  });
}

export function reviewView(row: ReviewRow) {
  return {
    id: row.id,
    proposalId: row.proposalId,
    score: row.score,
    comments: row.comments ?? null,
    reviewerId: row.reviewerId,
  };
}
