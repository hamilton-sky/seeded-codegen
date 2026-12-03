import { inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { assessments, claimItems, claims, policies } from '../db/schema.ts';

export type PolicyRow = typeof policies.$inferSelect;
export type ClaimRow = typeof claims.$inferSelect;
export type ItemRow = typeof claimItems.$inferSelect;
export type AssessmentRow = typeof assessments.$inferSelect;

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export async function policyViews(db: Db, rows: PolicyRow[]) {
  if (rows.length === 0) return [];
  const counts = await db
    .select({ policyId: claims.policyId, n: sql<number>`count(*)`.mapWith(Number) })
    .from(claims)
    .where(inArray(claims.policyId, rows.map((r) => r.id)))
    .groupBy(claims.policyId);
  const byPolicy = new Map(counts.map((c) => [c.policyId, c.n]));
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    holder: r.holder,
    product: r.product,
    coverageLimit: r.coverageLimit,
    claimCount: byPolicy.get(r.id) ?? 0,
  }));
}

export async function claimViews(db: Db, rows: ClaimRow[]) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const itemTotals = await db
    .select({
      claimId: claimItems.claimId,
      n: sql<number>`count(*)`.mapWith(Number),
      total: sql<number>`coalesce(sum(${claimItems.amount}), 0)`.mapWith(Number),
    })
    .from(claimItems)
    .where(inArray(claimItems.claimId, ids))
    .groupBy(claimItems.claimId);
  const assessmentCounts = await db
    .select({ claimId: assessments.claimId, n: sql<number>`count(*)`.mapWith(Number) })
    .from(assessments)
    .where(inArray(assessments.claimId, ids))
    .groupBy(assessments.claimId);
  const items = new Map(itemTotals.map((i) => [i.claimId, i]));
  const decisions = new Map(assessmentCounts.map((a) => [a.claimId, a.n]));
  return rows.map((r) => ({
    id: r.id,
    policyId: r.policyId,
    summary: r.summary,
    cause: r.cause,
    incidentDate: r.incidentDate,
    fileBy: r.fileBy,
    status: r.status,
    claimantId: r.claimantId,
    itemCount: items.get(r.id)?.n ?? 0,
    claimedTotal: round2(items.get(r.id)?.total ?? 0),
    assessmentCount: decisions.get(r.id) ?? 0,
  }));
}

export function itemView(row: ItemRow) {
  return {
    id: row.id,
    claimId: row.claimId,
    description: row.description,
    quantity: row.quantity,
    unitPrice: row.unitPrice,
    amount: row.amount,
    addedBy: row.addedBy,
  };
}

export function assessmentView(row: AssessmentRow) {
  return {
    id: row.id,
    claimId: row.claimId,
    recommendation: row.recommendation,
    amount: row.amount,
    note: row.note,
    adjusterId: row.adjusterId,
  };
}
