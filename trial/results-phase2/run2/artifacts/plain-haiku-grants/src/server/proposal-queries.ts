import { and, eq, gte, ilike, lte, or, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { proposals, reviews } from '../db/schema.ts';
import { PROPOSAL_STATUSES, type ProposalStatus } from '../shared/proposals.ts';
import type { Proposal } from '../shared/types.ts';
import { badRequest, notFound } from './common.ts';

export const reviewCountSql = sql<number>`(select count(*)::int from ${reviews} where ${reviews.proposalId} = ${proposals.id})`;
// Exact average (used for funding and filtering); rounded to two decimals only when shown.
export const averageSql = sql<number | null>`(select avg(${reviews.score})::float8 from ${reviews} where ${reviews.proposalId} = ${proposals.id})`;

export const proposalColumns = {
  id: proposals.id,
  organisationId: proposals.organisationId,
  title: proposals.title,
  summary: proposals.summary,
  amountCents: proposals.amountCents,
  status: proposals.status,
  applicantId: proposals.applicantId,
  reviewCount: reviewCountSql,
  averageScore: averageSql,
};

export interface ProposalRow {
  id: string;
  organisationId: string;
  title: string;
  summary: string;
  amountCents: number;
  status: string;
  applicantId: string;
  reviewCount: number;
  averageScore: number | null;
}

export function toProposal(r: ProposalRow): Proposal {
  return {
    id: r.id,
    organisationId: r.organisationId,
    title: r.title,
    summary: r.summary,
    amountRequested: r.amountCents / 100,
    status: r.status as ProposalStatus,
    applicantId: r.applicantId,
    reviewCount: Number(r.reviewCount),
    averageScore: r.averageScore === null ? null : Math.round(r.averageScore * 100) / 100,
  };
}

export async function loadProposal(db: Db, id: string): Promise<Proposal> {
  const [row] = await db.select(proposalColumns).from(proposals).where(eq(proposals.id, id));
  if (!row) throw notFound('Application not found');
  return toProposal(row);
}

export interface ListFilters {
  words: string[];
  status?: ProposalStatus;
  organisationId?: string;
  amountGte?: number;
  amountLte?: number;
  averageGte?: number;
  limit: number;
  offset: number;
}

function text(q: Record<string, unknown>, key: string): string | undefined {
  const v = q[key];
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t === '' ? undefined : t;
}

function num(q: Record<string, unknown>, key: string): number | undefined {
  const t = text(q, key);
  if (t === undefined) return undefined;
  const n = Number(t);
  if (!Number.isFinite(n)) throw badRequest(`${key} must be a number`);
  return n;
}

function whole(q: Record<string, unknown>, key: string, fallback: number, min: number, max: number): number {
  const t = text(q, key);
  if (t === undefined) return fallback;
  const n = Number(t);
  if (!Number.isInteger(n) || n < min || n > max) throw badRequest(`${key} must be a whole number from ${min} to ${max}`);
  return n;
}

export function parseListFilters(q: Record<string, unknown>): ListFilters {
  const status = text(q, 'status');
  if (status !== undefined && !(PROPOSAL_STATUSES as readonly string[]).includes(status)) {
    throw badRequest('Unknown status');
  }
  const words = (text(q, 'q') ?? '').split(/\s+/).filter((w) => w.length > 0).slice(0, 10);
  return {
    words,
    status: status as ProposalStatus | undefined,
    organisationId: text(q, 'organisationId'),
    amountGte: num(q, 'amountRequested.gte'),
    amountLte: num(q, 'amountRequested.lte'),
    averageGte: num(q, 'averageScore.gte'),
    limit: whole(q, 'limit', 10, 1, 100),
    offset: whole(q, 'offset', 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

// Every word must appear in the title or the summary, in any order, any case.
export function buildWhere(f: ListFilters): SQL | undefined {
  const conds: SQL[] = [];
  for (const word of f.words) {
    const pattern = `%${escapeLike(word)}%`;
    const c = or(ilike(proposals.title, pattern), ilike(proposals.summary, pattern));
    if (c) conds.push(c);
  }
  if (f.status !== undefined) conds.push(eq(proposals.status, f.status));
  if (f.organisationId !== undefined) conds.push(eq(proposals.organisationId, f.organisationId));
  if (f.amountGte !== undefined) conds.push(gte(proposals.amountCents, Math.round(f.amountGte * 100)));
  if (f.amountLte !== undefined) conds.push(lte(proposals.amountCents, Math.round(f.amountLte * 100)));
  if (f.averageGte !== undefined) conds.push(sql`${averageSql} >= ${f.averageGte}`);
  return conds.length > 0 ? and(...conds) : undefined;
}
