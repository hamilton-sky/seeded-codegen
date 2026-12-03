import { inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { assessments, claimItems, claims, policies } from "../db/schema.ts";
import { fromCents } from "../shared/common.ts";

export type PolicyRow = typeof policies.$inferSelect;
export type ClaimRow = typeof claims.$inferSelect;
export type ItemRow = typeof claimItems.$inferSelect;
export type AssessmentRow = typeof assessments.$inferSelect;

export type Totals = { itemCount: number; claimedCents: number; assessmentCount: number };
export const noTotals: Totals = { itemCount: 0, claimedCents: 0, assessmentCount: 0 };

export async function policyViews(db: Db, rows: PolicyRow[]) {
  const counts = new Map<string, number>();
  const ids = rows.map((r) => r.id);
  if (ids.length > 0) {
    const linked = await db
      .select({ policyId: claims.policyId })
      .from(claims)
      .where(inArray(claims.policyId, ids));
    for (const c of linked) counts.set(c.policyId, (counts.get(c.policyId) ?? 0) + 1);
  }
  return rows.map((r) => policyView(r, counts.get(r.id) ?? 0));
}

export function policyView(r: PolicyRow, claimCount: number) {
  return {
    id: r.id,
    number: r.number,
    holder: r.holder,
    product: r.product,
    coverageLimit: fromCents(r.coverageLimitCents),
    claimCount,
  };
}

export async function claimTotals(db: Db, ids: string[]): Promise<Map<string, Totals>> {
  const totals = new Map<string, Totals>();
  if (ids.length === 0) return totals;
  const get = (id: string): Totals => {
    let t = totals.get(id);
    if (!t) {
      t = { itemCount: 0, claimedCents: 0, assessmentCount: 0 };
      totals.set(id, t);
    }
    return t;
  };
  const items = await db.select().from(claimItems).where(inArray(claimItems.claimId, ids));
  for (const it of items) {
    const t = get(it.claimId);
    t.itemCount += 1;
    t.claimedCents += it.quantity * it.unitPriceCents;
  }
  const decided = await db
    .select({ claimId: assessments.claimId })
    .from(assessments)
    .where(inArray(assessments.claimId, ids));
  for (const a of decided) get(a.claimId).assessmentCount += 1;
  return totals;
}

export async function claimViews(db: Db, rows: ClaimRow[]) {
  const totals = await claimTotals(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((r) => claimView(r, totals.get(r.id) ?? noTotals));
}

export function claimView(r: ClaimRow, t: Totals) {
  return {
    id: r.id,
    policyId: r.policyId,
    summary: r.summary,
    cause: r.cause,
    incidentDate: r.incidentDate,
    fileBy: r.fileBy ?? null,
    status: r.status,
    claimantId: r.claimantId,
    itemCount: t.itemCount,
    claimedTotal: fromCents(t.claimedCents),
    assessmentCount: t.assessmentCount,
  };
}

export function itemView(r: ItemRow) {
  return {
    id: r.id,
    claimId: r.claimId,
    description: r.description,
    quantity: r.quantity,
    unitPrice: fromCents(r.unitPriceCents),
    amount: fromCents(r.quantity * r.unitPriceCents),
    addedBy: r.addedBy,
  };
}

export function assessmentView(r: AssessmentRow) {
  return {
    id: r.id,
    claimId: r.claimId,
    recommendation: r.recommendation,
    amount: fromCents(r.amountCents),
    note: r.note ?? null,
    adjusterId: r.adjusterId,
  };
}
