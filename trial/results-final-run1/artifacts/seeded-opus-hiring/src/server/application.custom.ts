// Hand-written rules for Application: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { and, eq, ne, notInArray } from "drizzle-orm";
import { applications, type Application } from "../db/application-schema.ts";
import { openings } from "../db/opening-schema.ts";
import type { CreateApplication, ReplaceApplication, UpdateApplication } from "../shared/application.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

/** Stages after which a candidate may apply to the same role again. */
const CLOSED_OUT = ["rejected", "withdrawn"];

/** 409 when the candidate already has a live application (not rejected or withdrawn) for the role. */
async function assertNoLiveApplication(db: Tx, openingId: string, candidateId: string, exceptId?: string): Promise<void> {
  const conditions = [
    eq(applications.openingId, openingId),
    eq(applications.candidateId, candidateId),
    notInArray(applications.stage, CLOSED_OUT),
  ];
  if (exceptId !== undefined) conditions.push(ne(applications.id, exceptId));
  const existing = await db.select({ id: applications.id }).from(applications).where(and(...conditions)).limit(1);
  if (existing.length > 0) {
    throw new HttpError(409, "this candidate has already applied to this role");
  }
}

/**
 * Runs on POST /applications after the body validated, before the insert. A candidate applies to a role only once,
 * unless the earlier application was rejected or withdrawn.
 */
export async function beforeCreate(input: CreateApplication, ctx: HookContext): Promise<CreateApplication> {
  await assertNoLiveApplication(ctx.db, input.openingId, input.candidateId);
  return input;
}

/**
 * Runs on PUT /applications/:id, PATCH /applications/:id before anything is written. Moving an application to another
 * role or candidate must keep the once-per-role rule, and may only move it into a role that is open.
 */
export async function beforeUpdate(row: Application, change: Change<ReplaceApplication | UpdateApplication>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const openingId = change.input.openingId ?? row.openingId;
  const candidateId = change.input.candidateId ?? row.candidateId;
  if (openingId === row.openingId && candidateId === row.candidateId) return;

  if (openingId !== row.openingId) {
    const [opening] = await ctx.db.select({ status: openings.status }).from(openings).where(eq(openings.id, openingId));
    if (!opening) throw new HttpError(400, "openingId does not name a role");
    if (opening.status !== "open") throw new HttpError(409, "applications can only move to a role that is open");
  }
  if (!CLOSED_OUT.includes(row.stage)) {
    await assertNoLiveApplication(ctx.db, openingId, candidateId, row.id);
  }
}

/**
 * The effect of POST /applications/:id/hire (offer -> hired): only into a role that is still open; once the role has
 * hired as many people as its headcount, it is filled.
 */
export async function hire(row: Application, _before: Application, _body: unknown, ctx: HookContext): Promise<Application> {
  const [opening] = await ctx.db.select().from(openings).where(eq(openings.id, row.openingId));
  if (!opening) throw new HttpError(409, "the application's role no longer exists");
  if (opening.status !== "open") {
    throw new HttpError(409, "you can only hire into a role that is open");
  }
  const hired = await ctx.db
    .select({ id: applications.id })
    .from(applications)
    .where(and(eq(applications.openingId, opening.id), eq(applications.stage, "hired")));
  if (hired.length >= opening.headcount) {
    await ctx.db.update(openings).set({ status: "filled" }).where(eq(openings.id, opening.id));
  }
  return row;
}
