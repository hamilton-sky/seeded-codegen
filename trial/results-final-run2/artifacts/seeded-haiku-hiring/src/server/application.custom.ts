// Hand-written rules for Application: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { and, count, eq, ne, notInArray } from "drizzle-orm";
import { applications, type Application } from "../db/application-schema.ts";
import { candidates } from "../db/candidate-schema.ts";
import { openings } from "../db/opening-schema.ts";
import type { CreateApplication, ReplaceApplication, UpdateApplication } from "../shared/application.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

/** Stages that no longer count as an application: a candidate may apply to the same role again after these. */
const ENDED_STAGES = ["rejected", "withdrawn"];

/**
 * Checks that a candidate may apply to (or be moved onto) an opening: the opening exists and is open, the candidate
 * exists, and the candidate has no live application there (other than `exceptId`, the row being changed).
 */
async function assertCanApply(db: Tx, openingId: string, candidateId: string, exceptId?: string): Promise<void> {
  const [opening] = await db.select().from(openings).where(eq(openings.id, openingId)).limit(1);
  if (!opening) throw new HttpError(400, "unknown opening");
  if (opening.status !== "open") throw new HttpError(409, "applications are only accepted while the role is open");

  const [candidate] = await db.select().from(candidates).where(eq(candidates.id, candidateId)).limit(1);
  if (!candidate) throw new HttpError(400, "unknown candidate");

  const conditions = [
    eq(applications.openingId, openingId),
    eq(applications.candidateId, candidateId),
    notInArray(applications.stage, ENDED_STAGES),
  ];
  if (exceptId !== undefined) conditions.push(ne(applications.id, exceptId));
  const [live] = await db.select({ n: count() }).from(applications).where(and(...conditions));
  if (Number(live?.n ?? 0) > 0) {
    throw new HttpError(409, "this candidate already has an application for this role");
  }
}

/**
 * Runs on POST /applications after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateApplication, ctx: HookContext): Promise<CreateApplication> {
  await assertCanApply(ctx.db, input.openingId, input.candidateId);
  return input;
}

/**
 * Runs on PUT /applications/:id, PATCH /applications/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Application, change: Change<ReplaceApplication | UpdateApplication>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const input = change.input;
  const openingId = input.openingId ?? row.openingId;
  const candidateId = input.candidateId ?? row.candidateId;
  if (openingId === row.openingId && candidateId === row.candidateId) return;
  await assertCanApply(ctx.db, openingId, candidateId, row.id);
}

/**
 * The effect of the transition POST /applications/:id/hire (offer -> hired): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function hire(row: Application, _before: Application, _body: unknown, ctx: HookContext): Promise<Application> {
  const [opening] = await ctx.db.select().from(openings).where(eq(openings.id, row.openingId)).limit(1);
  if (!opening) throw new HttpError(409, "the role of this application no longer exists");
  if (opening.status !== "open") throw new HttpError(409, "people can only be hired into an open role");

  // The row has already moved to hired in this transaction, so it is counted here.
  const [hired] = await ctx.db
    .select({ n: count() })
    .from(applications)
    .where(and(eq(applications.openingId, row.openingId), eq(applications.stage, "hired")));
  if (Number(hired?.n ?? 0) >= opening.headcount) {
    await ctx.db.update(openings).set({ status: "filled" }).where(eq(openings.id, opening.id));
  }
  return row;
}
