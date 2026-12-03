import { and, asc, eq, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { applications, candidates, interviews, openings } from "../db/schema.ts";
import type { Application } from "../shared/applications.ts";
import type { Candidate } from "../shared/candidates.ts";
import type { Interview } from "../shared/interviews.ts";
import type { Opening } from "../shared/openings.ts";

type OpeningRow = typeof openings.$inferSelect;
type CandidateRow = typeof candidates.$inferSelect;
type ApplicationRow = typeof applications.$inferSelect;
type InterviewRow = typeof interviews.$inferSelect;

export async function openingsWithCounts(db: Db, rows: OpeningRow[]): Promise<Opening[]> {
  if (rows.length === 0) return [];
  const counts = await db
    .select({
      openingId: applications.openingId,
      total: sql<number>`count(*)::int`,
      hired: sql<number>`count(*) filter (where ${applications.stage} = 'hired')::int`,
    })
    .from(applications)
    .where(inArray(applications.openingId, rows.map((r) => r.id)))
    .groupBy(applications.openingId);
  const byId = new Map(counts.map((c) => [c.openingId, c]));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    department: r.department as Opening["department"],
    location: r.location,
    headcount: r.headcount,
    closesOn: r.closesOn,
    status: r.status as Opening["status"],
    applicationCount: byId.get(r.id)?.total ?? 0,
    hiredCount: byId.get(r.id)?.hired ?? 0,
  }));
}

export async function candidatesWithCounts(db: Db, rows: CandidateRow[]): Promise<Candidate[]> {
  if (rows.length === 0) return [];
  const counts = await db
    .select({ candidateId: applications.candidateId, total: sql<number>`count(*)::int` })
    .from(applications)
    .where(inArray(applications.candidateId, rows.map((r) => r.id)))
    .groupBy(applications.candidateId);
  const byId = new Map(counts.map((c) => [c.candidateId, c.total]));
  return rows.map((r) => ({
    id: r.id,
    fullName: r.fullName,
    email: r.email,
    source: r.source as Candidate["source"],
    phone: r.phone,
    applicationCount: byId.get(r.id) ?? 0,
  }));
}

export async function applicationsWithCounts(db: Db, rows: ApplicationRow[]): Promise<Application[]> {
  if (rows.length === 0) return [];
  const counts = await db
    .select({
      applicationId: interviews.applicationId,
      total: sql<number>`count(*)::int`,
      passed: sql<number>`count(*) filter (where ${interviews.passed})::int`,
      average: sql<string | null>`avg(${interviews.score})`,
    })
    .from(interviews)
    .where(inArray(interviews.applicationId, rows.map((r) => r.id)))
    .groupBy(interviews.applicationId);
  const byId = new Map(counts.map((c) => [c.applicationId, c]));
  return rows.map((r) => {
    const c = byId.get(r.id);
    const avg = c?.average == null ? null : Math.round(Number(c.average) * 100) / 100;
    return {
      id: r.id,
      openingId: r.openingId,
      candidateId: r.candidateId,
      coverNote: r.coverNote,
      stage: r.stage as Application["stage"],
      interviewCount: c?.total ?? 0,
      passCount: c?.passed ?? 0,
      averageScore: c && c.total > 0 ? avg : null,
    };
  });
}

export function toInterview(r: InterviewRow): Interview {
  return {
    id: r.id,
    applicationId: r.applicationId,
    score: r.score,
    passed: r.passed,
    notes: r.notes,
    interviewerId: r.interviewerId,
  };
}

export async function loadOpening(db: Db, id: string): Promise<Opening | null> {
  const rows = await db.select().from(openings).where(eq(openings.id, id));
  const [o] = await openingsWithCounts(db, rows);
  return o ?? null;
}

export async function loadCandidate(db: Db, id: string): Promise<Candidate | null> {
  const rows = await db.select().from(candidates).where(eq(candidates.id, id));
  const [c] = await candidatesWithCounts(db, rows);
  return c ?? null;
}

export async function loadApplication(db: Db, id: string): Promise<(Application & { offerMade: boolean }) | null> {
  const rows = await db.select().from(applications).where(eq(applications.id, id));
  const [a] = await applicationsWithCounts(db, rows);
  return a && rows[0] ? { ...a, offerMade: rows[0].offerMade } : null;
}

export function publicApplication(a: Application & { offerMade?: boolean }): Application {
  const { offerMade: _drop, ...rest } = a;
  return rest;
}

export async function listApplications(
  db: Db,
  where: SQL | undefined,
  limit?: number,
  offset?: number,
): Promise<{ items: Application[]; total: number }> {
  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(applications)
    .where(where);
  let q = db.select().from(applications).where(where).orderBy(asc(applications.createdAt), asc(applications.id)).$dynamic();
  if (limit !== undefined) q = q.limit(limit);
  if (offset !== undefined) q = q.offset(offset);
  const rows = await q;
  return { items: await applicationsWithCounts(db, rows), total };
}

/** Closes every open or on-hold role whose closing date is before `today` (YYYY-MM-DD). */
export async function closeExpiredOpenings(db: Db, today: string): Promise<number> {
  const closed = await db
    .update(openings)
    .set({ status: "closed" })
    .where(
      and(
        or(eq(openings.status, "open"), eq(openings.status, "on-hold")),
        sql`${openings.closesOn} is not null`,
        lt(openings.closesOn, today),
      ),
    )
    .returning({ id: openings.id });
  return closed.length;
}
