import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { assessments, claimItems, claims, policies } from '../db/schema.ts';
import { HttpError } from './errors.ts';

export async function loadPolicy(db: Db, id: string) {
  const [row] = await db.select().from(policies).where(eq(policies.id, id));
  if (!row) throw new HttpError(404, `No policy with id ${id}`);
  return row;
}

export async function loadClaim(db: Db, id: string) {
  const [row] = await db.select().from(claims).where(eq(claims.id, id));
  if (!row) throw new HttpError(404, `No claim with id ${id}`);
  return row;
}

export async function loadItem(db: Db, id: string) {
  const [row] = await db.select().from(claimItems).where(eq(claimItems.id, id));
  if (!row) throw new HttpError(404, `No claim item with id ${id}`);
  return row;
}

export async function loadAssessment(db: Db, id: string) {
  const [row] = await db.select().from(assessments).where(eq(assessments.id, id));
  if (!row) throw new HttpError(404, `No assessment with id ${id}`);
  return row;
}
