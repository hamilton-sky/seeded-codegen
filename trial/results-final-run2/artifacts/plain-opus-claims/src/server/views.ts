import { eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { assessments, claimItems, claims, policies } from "../db/schema.ts";
import { roundMoney } from "../shared/common.ts";
import type { Policy, Product } from "../shared/policies.ts";
import type { Cause, Claim, ClaimStatus } from "../shared/claims.ts";
import type { ClaimItem } from "../shared/claim-items.ts";
import type { Assessment, Recommendation } from "../shared/assessments.ts";

export type PolicyRow = typeof policies.$inferSelect;
export type ClaimRow = typeof claims.$inferSelect;
export type ClaimItemRow = typeof claimItems.$inferSelect;
export type AssessmentRow = typeof assessments.$inferSelect;

export async function policyViews(db: Db, rows: PolicyRow[]): Promise<Policy[]> {
  const counts = new Map<string, number>();
  const ids = rows.map((r) => r.id);
  if (ids.length) {
    const agg = await db
      .select({ policyId: claims.policyId, n: sql<number>`count(*)::int` })
      .from(claims)
      .where(inArray(claims.policyId, ids))
      .groupBy(claims.policyId);
    for (const a of agg) counts.set(a.policyId, Number(a.n));
  }
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    holder: r.holder,
    product: r.product as Product,
    coverageLimit: r.coverageLimit,
    claimCount: counts.get(r.id) ?? 0,
  }));
}

export async function claimViews(db: Db, rows: ClaimRow[]): Promise<Claim[]> {
  const items = new Map<string, { n: number; total: number }>();
  const assessed = new Map<string, number>();
  const ids = rows.map((r) => r.id);
  if (ids.length) {
    const itemAgg = await db
      .select({
        claimId: claimItems.claimId,
        n: sql<number>`count(*)::int`,
        total: sql<number>`coalesce(sum(${claimItems.amount}), 0)::float8`,
      })
      .from(claimItems)
      .where(inArray(claimItems.claimId, ids))
      .groupBy(claimItems.claimId);
    for (const a of itemAgg) items.set(a.claimId, { n: Number(a.n), total: Number(a.total) });
    const assessAgg = await db
      .select({ claimId: assessments.claimId, n: sql<number>`count(*)::int` })
      .from(assessments)
      .where(inArray(assessments.claimId, ids))
      .groupBy(assessments.claimId);
    for (const a of assessAgg) assessed.set(a.claimId, Number(a.n));
  }
  return rows.map((r) => ({
    id: r.id,
    policyId: r.policyId,
    summary: r.summary,
    cause: r.cause as Cause,
    incidentDate: r.incidentDate,
    fileBy: r.fileBy ?? null,
    status: r.status as ClaimStatus,
    claimantId: r.claimantId,
    itemCount: items.get(r.id)?.n ?? 0,
    claimedTotal: roundMoney(items.get(r.id)?.total ?? 0),
    assessmentCount: assessed.get(r.id) ?? 0,
  }));
}

export function claimItemView(r: ClaimItemRow): ClaimItem {
  return {
    id: r.id,
    claimId: r.claimId,
    description: r.description,
    quantity: r.quantity,
    unitPrice: r.unitPrice,
    amount: r.amount,
    addedBy: r.addedBy,
  };
}

export function assessmentView(r: AssessmentRow): Assessment {
  return {
    id: r.id,
    claimId: r.claimId,
    recommendation: r.recommendation as Recommendation,
    amount: r.amount,
    note: r.note ?? null,
    adjusterId: r.adjusterId,
  };
}

export async function findPolicy(db: Db, id: string): Promise<PolicyRow | undefined> {
  const rows = await db.select().from(policies).where(eq(policies.id, id));
  return rows[0];
}

export async function findClaim(db: Db, id: string): Promise<ClaimRow | undefined> {
  const rows = await db.select().from(claims).where(eq(claims.id, id));
  return rows[0];
}

export async function claimView(db: Db, row: ClaimRow): Promise<Claim> {
  const [view] = await claimViews(db, [row]);
  return view as Claim;
}
