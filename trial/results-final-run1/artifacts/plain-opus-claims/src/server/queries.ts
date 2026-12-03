import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { assessments, claimItems, claims, policies } from "../db/schema.ts";
import type { Claim } from "../shared/claims.ts";
import type { Policy } from "../shared/policies.ts";

const round2 = (n: number) => Math.round(Number(n) * 100) / 100;

const policyFields = {
  id: policies.id,
  number: policies.number,
  holder: policies.holder,
  product: policies.product,
  coverageLimit: policies.coverageLimit,
  claimCount: sql<number>`(select count(*)::int from claims c where c.policy_id = "policies"."id")`,
};

export async function findPolicies(db: Db, where?: SQL): Promise<Policy[]> {
  const rows = await db
    .select(policyFields)
    .from(policies)
    .where(where)
    .orderBy(asc(policies.createdAt), asc(policies.id));
  return rows.map((r) => ({ ...r, product: r.product as Policy["product"], claimCount: Number(r.claimCount) }));
}

export async function findPolicy(db: Db, id: string): Promise<Policy | undefined> {
  return (await findPolicies(db, eq(policies.id, id)))[0];
}

const claimFields = {
  id: claims.id,
  policyId: claims.policyId,
  summary: claims.summary,
  cause: claims.cause,
  incidentDate: claims.incidentDate,
  fileBy: claims.fileBy,
  status: claims.status,
  claimantId: claims.claimantId,
  itemCount: sql<number>`(select count(*)::int from claim_items ci where ci.claim_id = "claims"."id")`,
  claimedTotal: sql<number>`(select coalesce(sum(ci.amount), 0)::float8 from claim_items ci where ci.claim_id = "claims"."id")`,
  assessmentCount: sql<number>`(select count(*)::int from assessments a where a.claim_id = "claims"."id")`,
};

type ClaimRow = { [K in keyof typeof claimFields]: unknown };

function toClaim(r: ClaimRow): Claim {
  return {
    id: r.id as string,
    policyId: r.policyId as string,
    summary: r.summary as string,
    cause: r.cause as Claim["cause"],
    incidentDate: r.incidentDate as string,
    fileBy: (r.fileBy as string | null) ?? null,
    status: r.status as Claim["status"],
    claimantId: r.claimantId as string,
    itemCount: Number(r.itemCount),
    claimedTotal: round2(Number(r.claimedTotal)),
    assessmentCount: Number(r.assessmentCount),
  };
}

export async function findClaims(
  db: Db,
  filters: { status?: string; cause?: string; policyId?: string },
  page?: { limit: number; offset: number },
): Promise<{ items: Claim[]; total: number }> {
  const conds: SQL[] = [];
  if (filters.status !== undefined) conds.push(eq(claims.status, filters.status));
  if (filters.cause !== undefined) conds.push(eq(claims.cause, filters.cause));
  if (filters.policyId !== undefined) conds.push(eq(claims.policyId, filters.policyId));
  const where = conds.length ? and(...conds) : undefined;
  const base = db.select(claimFields).from(claims).where(where).orderBy(asc(claims.createdAt), asc(claims.id));
  const rows = page ? await base.limit(page.limit).offset(page.offset) : await base;
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(claims).where(where);
  return { items: rows.map(toClaim), total: Number(total) };
}

export async function findClaim(db: Db, id: string): Promise<Claim | undefined> {
  const rows = await db.select(claimFields).from(claims).where(eq(claims.id, id));
  return rows[0] ? toClaim(rows[0]) : undefined;
}

export function itemsOf(db: Db, where?: SQL) {
  return db
    .select({
      id: claimItems.id,
      claimId: claimItems.claimId,
      description: claimItems.description,
      quantity: claimItems.quantity,
      unitPrice: claimItems.unitPrice,
      amount: claimItems.amount,
      addedBy: claimItems.addedBy,
    })
    .from(claimItems)
    .where(where)
    .orderBy(asc(claimItems.createdAt), asc(claimItems.id));
}

export function assessmentsOf(db: Db, where?: SQL) {
  return db
    .select({
      id: assessments.id,
      claimId: assessments.claimId,
      recommendation: assessments.recommendation,
      amount: assessments.amount,
      note: assessments.note,
      adjusterId: assessments.adjusterId,
    })
    .from(assessments)
    .where(where)
    .orderBy(asc(assessments.createdAt), asc(assessments.id));
}
