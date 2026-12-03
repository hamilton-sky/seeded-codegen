import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { assessments, claimItems, claims, policies } from "../db/schema.ts";
import { HttpError } from "./errors.ts";

export async function findPolicy(db: Db, id: string) {
  const [row] = await db.select().from(policies).where(eq(policies.id, id)).limit(1);
  if (!row) throw new HttpError(404, "no such policy");
  return row;
}

export async function findClaim(db: Db, id: string) {
  const [row] = await db.select().from(claims).where(eq(claims.id, id)).limit(1);
  if (!row) throw new HttpError(404, "no such claim");
  return row;
}

export async function findItem(db: Db, id: string) {
  const [row] = await db.select().from(claimItems).where(eq(claimItems.id, id)).limit(1);
  if (!row) throw new HttpError(404, "no such claim item");
  return row;
}

export async function findAssessment(db: Db, id: string) {
  const [row] = await db.select().from(assessments).where(eq(assessments.id, id)).limit(1);
  if (!row) throw new HttpError(404, "no such assessment");
  return row;
}

export async function policyExists(db: Db, id: string): Promise<boolean> {
  const rows = await db.select({ id: policies.id }).from(policies).where(eq(policies.id, id)).limit(1);
  return rows.length > 0;
}

export async function claimExists(db: Db, id: string): Promise<boolean> {
  const rows = await db.select({ id: claims.id }).from(claims).where(eq(claims.id, id)).limit(1);
  return rows.length > 0;
}
