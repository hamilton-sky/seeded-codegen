import { and, count, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { applications, candidates, interviews, openings } from "../db/schema.ts";

export type OpeningRow = typeof openings.$inferSelect;
export type CandidateRow = typeof candidates.$inferSelect;
export type ApplicationRow = typeof applications.$inferSelect;
export type InterviewRow = typeof interviews.$inferSelect;

export async function hiredCount(db: Db, openingId: string): Promise<number> {
  const [result] = await db
    .select({ n: count() })
    .from(applications)
    .where(and(eq(applications.openingId, openingId), eq(applications.stage, "hired")));
  return result.n;
}

export async function openingView(db: Db, row: OpeningRow) {
  const [result] = await db
    .select({ n: count() })
    .from(applications)
    .where(eq(applications.openingId, row.id));
  return {
    id: row.id,
    title: row.title,
    department: row.department,
    location: row.location,
    headcount: row.headcount,
    closesOn: row.closesOn,
    status: row.status,
    applicationCount: result.n,
    hiredCount: await hiredCount(db, row.id),
  };
}

export async function candidateView(db: Db, row: CandidateRow) {
  const [result] = await db
    .select({ n: count() })
    .from(applications)
    .where(eq(applications.candidateId, row.id));
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    source: row.source,
    phone: row.phone,
    applicationCount: result.n,
  };
}

export async function applicationView(db: Db, row: ApplicationRow) {
  const marks = await db
    .select({ score: interviews.score, passed: interviews.passed })
    .from(interviews)
    .where(eq(interviews.applicationId, row.id));
  const interviewCount = marks.length;
  const passCount = marks.filter((mark) => mark.passed).length;
  const total = marks.reduce((sum, mark) => sum + mark.score, 0);
  return {
    id: row.id,
    openingId: row.openingId,
    candidateId: row.candidateId,
    coverNote: row.coverNote,
    stage: row.stage,
    interviewCount,
    passCount,
    averageScore: interviewCount === 0 ? null : Math.round((total / interviewCount) * 100) / 100,
  };
}

export function interviewView(row: InterviewRow) {
  return {
    id: row.id,
    applicationId: row.applicationId,
    score: row.score,
    passed: row.passed,
    notes: row.notes,
    interviewerId: row.interviewerId,
  };
}
