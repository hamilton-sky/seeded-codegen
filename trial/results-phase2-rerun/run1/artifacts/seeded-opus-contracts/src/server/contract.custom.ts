// Hand-written rules for Contract: the hooks the generated router calls and the effects of its transitions.
// hookSets: noticeBy. The generated tests assert these fields for presence and type only.
import { eq } from "drizzle-orm";
import { contracts, type Contract } from "../db/contract-schema.ts";
import type { CreateContract, UpdateContract } from "../shared/contract.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

const DEFAULT_NOTICE_DAYS = 60;

/** Parses YYYY-MM-DD as a UTC date. */
function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The day `days` days before `day`. */
function minusDays(day: string, days: number): string {
  const d = parseDay(day);
  d.setUTCDate(d.getUTCDate() - days);
  return formatDay(d);
}

/** The day `months` months after `day`; a day past the end of the target month becomes its last day (Jan 31 + 1 = Feb 28). */
function plusMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const targetMonthIndex = m - 1 + months;
  const ty = y + Math.floor(targetMonthIndex / 12);
  const tm = ((targetMonthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return formatDay(new Date(Date.UTC(ty, tm, Math.min(d, lastDay))));
}

/** Today's date on the server, UTC. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** The last day notice can be given: the end date less the notice days. */
function noticeByOf(endDate: string, noticeDays: number): string {
  return minusDays(endDate, noticeDays);
}

const LOCKED_STATES = new Set(["terminated", "expired"]);

async function setNoticeBy(id: string, noticeBy: string, ctx: HookContext): Promise<Contract> {
  const [row] = await ctx.db.update(contracts).set({ noticeBy }).where(eq(contracts.id, id)).returning();
  return row;
}

/** Works out the last notice day of a new contract. */
export async function beforeCreate(input: CreateContract, _ctx: HookContext): Promise<CreateContract> {
  const noticeDays = input.noticeDays ?? DEFAULT_NOTICE_DAYS;
  return { ...input, noticeBy: noticeByOf(input.endDate, noticeDays) } as CreateContract;
}

/**
 * Terminated and expired contracts are kept as they are: any change is a 409. Otherwise the last notice day is worked
 * out again from the end date and notice days the row will have, and stored in the same transaction.
 */
export async function beforeUpdate(row: Contract, change: Change<UpdateContract>, ctx: HookContext): Promise<void> {
  if (LOCKED_STATES.has(row.status)) {
    throw new HttpError(409, `A ${row.status} contract is kept as it is and can't be changed`);
  }
  if (change.op === "counter") return;
  const input = change.input as Partial<UpdateContract>;
  const endDate = input.endDate ?? row.endDate;
  const noticeDays = input.noticeDays ?? (change.op === "replace" ? DEFAULT_NOTICE_DAYS : row.noticeDays);
  const noticeBy = noticeByOf(endDate, noticeDays);
  (input as Record<string, unknown>).noticeBy = noticeBy;
  if (noticeBy !== row.noticeBy) await setNoticeBy(row.id, noticeBy, ctx);
}

/** Only a draft can be deleted. */
export async function beforeDelete(row: Contract, _ctx: HookContext): Promise<void> {
  if (row.status !== "draft") {
    throw new HttpError(409, "Only a draft contract can be deleted");
  }
}

/** A contract is activated only once its signed PDF is attached. */
export async function activate(row: Contract, _before: Contract, _body: unknown, ctx: HookContext): Promise<Contract> {
  if (!row.document) {
    throw new HttpError(409, "Attach the signed contract (PDF) before activating it");
  }
  return setNoticeBy(row.id, noticeByOf(row.endDate, row.noticeDays), ctx);
}

/** Moves the end date on by the renewal months, and the last notice day with it. */
export async function renew(row: Contract, _before: Contract, _body: unknown, ctx: HookContext): Promise<Contract> {
  const endDate = plusMonths(row.endDate, row.renewalMonths);
  const [updated] = await ctx.db
    .update(contracts)
    .set({ endDate, noticeBy: noticeByOf(endDate, row.noticeDays) })
    .where(eq(contracts.id, row.id))
    .returning();
  return updated;
}

/** An active contract can be terminated up to and including its last notice day, never after. */
export async function terminate(row: Contract, _before: Contract, _body: unknown, _ctx: HookContext): Promise<Contract> {
  const noticeBy = row.noticeBy ?? noticeByOf(row.endDate, row.noticeDays);
  if (today() > noticeBy) {
    throw new HttpError(409, `The last day to give notice was ${noticeBy}: this contract can no longer be terminated`);
  }
  return row;
}

/** An active contract can be marked expired only once its end date has passed. */
export async function expire(row: Contract, _before: Contract, _body: unknown, _ctx: HookContext): Promise<Contract> {
  if (!(row.endDate < today())) {
    throw new HttpError(409, `This contract ends on ${row.endDate}: it can be marked expired only after that day`);
  }
  return row;
}
