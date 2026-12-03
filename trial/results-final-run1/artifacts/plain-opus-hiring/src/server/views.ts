import { and, eq, inArray, lt, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import {
  applications,
  candidates,
  interviews,
  openings,
  type ApplicationRow,
  type CandidateRow,
  type InterviewRow,
  type OpeningRow,
} from "../db/schema.ts";
import type { Opening, OpeningStatus } from "../shared/openings.ts";
import type { Candidate } from "../shared/candidates.ts";
import type { Application, Stage } from "../shared/applications.ts";
import type { Interview } from "../shared/interviews.ts";
import { notFound } from "./http.ts";

export async function openingViews(db: Db, rows: OpeningRow[]): Promise<Opening[]> {
  if (rows.length === 0) return [];
  const counts = await db
    .select({
      openingId: applications.openingId,
      total: sql<number>`count(*)`.mapWith(Number),
      hired: sql<number>`count(*) filter (where ${applications.stage} = 'hired')`.mapWith(Number),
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
    status: r.status as OpeningStatus,
    applicationCount: byId.get(r.id)?.total ?? 0,
    hiredCount: byId.get(r.id)?.hired ?? 0,
  }));
}

export async function openingView(db: Db, row: OpeningRow): Promise<Opening> {
  return (await openingViews(db, [row]))[0]!;
}

export async function candidateViews(db: Db, rows: CandidateRow[]): Promise<Candidate[]> {
  if (rows.length === 0) return [];
  const counts = await db
    .select({
      candidateId: applications.candidateId,
      total: sql<number>`count(*)`.mapWith(Number),
    })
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

export async function candidateView(db: Db, row: CandidateRow): Promise<Candidate> {
  return (await candidateViews(db, [row]))[0]!;
}

export async function applicationViews(db: Db, rows: ApplicationRow[]): Promise<Application[]> {
  if (rows.length === 0) return [];
  const stats = await db
    .select({
      applicationId: interviews.applicationId,
      total: sql<number>`count(*)`.mapWith(Number),
      passed: sql<number>`count(*) filter (where ${interviews.passed})`.mapWith(Number),
      average: sql<number | null>`avg(${interviews.score})`.mapWith((v) =>
        v === null ? null : Number(v),
      ),
    })
    .from(interviews)
    .where(inArray(interviews.applicationId, rows.map((r) => r.id)))
    .groupBy(interviews.applicationId);
  const byId = new Map(stats.map((s) => [s.applicationId, s]));
  return rows.map((r) => {
    const s = byId.get(r.id);
    return {
      id: r.id,
      openingId: r.openingId,
      candidateId: r.candidateId,
      coverNote: r.coverNote,
      stage: r.stage as Stage,
      interviewCount: s?.total ?? 0,
      passCount: s?.passed ?? 0,
      averageScore: s && s.average !== null ? Math.round(s.average * 100) / 100 : null,
    };
  });
}

export async function applicationView(db: Db, row: ApplicationRow): Promise<Application> {
  return (await applicationViews(db, [row]))[0]!;
}

export function interviewView(r: InterviewRow): Interview {
  return {
    id: r.id,
    applicationId: r.applicationId,
    score: r.score,
    passed: r.passed,
    notes: r.notes,
    interviewerId: r.interviewerId,
  };
}

export async function findOpening(db: Db, id: string): Promise<OpeningRow | undefined> {
  const [row] = await db.select().from(openings).where(eq(openings.id, id));
  return row;
}
export async function getOpening(db: Db, id: string): Promise<OpeningRow> {
  const row = await findOpening(db, id);
  if (!row) throw notFound(`No role with id ${id}`);
  return row;
}

export async function findCandidate(db: Db, id: string): Promise<CandidateRow | undefined> {
  const [row] = await db.select().from(candidates).where(eq(candidates.id, id));
  return row;
}
export async function getCandidate(db: Db, id: string): Promise<CandidateRow> {
  const row = await findCandidate(db, id);
  if (!row) throw notFound(`No candidate with id ${id}`);
  return row;
}

export async function findApplication(db: Db, id: string): Promise<ApplicationRow | undefined> {
  const [row] = await db.select().from(applications).where(eq(applications.id, id));
  return row;
}
export async function getApplication(db: Db, id: string): Promise<ApplicationRow> {
  const row = await findApplication(db, id);
  if (!row) throw notFound(`No application with id ${id}`);
  return row;
}

export async function getInterview(db: Db, id: string): Promise<InterviewRow> {
  const [row] = await db.select().from(interviews).where(eq(interviews.id, id));
  if (!row) throw notFound(`No interview write-up with id ${id}`);
  return row;
}

/**
 * Keeps a role's status in step with its hires: an open role that has hired its headcount
 * is filled by itself.
 */
export async function syncFilled(db: Db, openingId: string): Promise<void> {
  const row = await findOpening(db, openingId);
  if (!row) return;
  const view = await openingView(db, row);
  if (row.status === "open" && view.hiredCount >= row.headcount) {
    await db.update(openings).set({ status: "filled" }).where(eq(openings.id, openingId));
  }
}

/** Closes every open or on-hold role whose closing date is before `today` (YYYY-MM-DD). */
export async function closeExpiredOpenings(db: Db, today: string): Promise<number> {
  const closed = await db
    .update(openings)
    .set({ status: "closed" })
    .where(and(lt(openings.closesOn, today), inArray(openings.status, ["open", "on-hold"])))
    .returning({ id: openings.id });
  return closed.length;
}
