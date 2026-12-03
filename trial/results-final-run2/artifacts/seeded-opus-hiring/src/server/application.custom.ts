// Hand-written rules for Application: the hooks the generated router calls and the handlers of its custom actions.
import { and, eq, ne, notInArray } from "drizzle-orm";
import { applications, type Application } from "../db/application-schema.ts";
import { openings } from "../db/opening-schema.ts";
import { candidates } from "../db/candidate-schema.ts";
import type { CreateApplication, UpdateApplication } from "../shared/application.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const CLOSED_STAGES = ["rejected", "withdrawn"];

async function requireParents(db: Tx, openingId: string, candidateId: string) {
  const [opening] = await db.select().from(openings).where(eq(openings.id, openingId));
  if (!opening) throw new HttpError(400, `unknown role ${openingId}`);
  const [candidate] = await db.select().from(candidates).where(eq(candidates.id, candidateId));
  if (!candidate) throw new HttpError(400, `unknown candidate ${candidateId}`);
  return opening;
}

/** Only one live application per candidate per role: another is allowed only after the earlier one was rejected or withdrawn. */
async function requireNoLiveApplication(db: Tx, openingId: string, candidateId: string, exceptId?: string) {
  const conds = [
    eq(applications.openingId, openingId),
    eq(applications.candidateId, candidateId),
    notInArray(applications.stage, CLOSED_STAGES),
  ];
  if (exceptId) conds.push(ne(applications.id, exceptId));
  const existing = await db.select({ id: applications.id }).from(applications).where(and(...conds));
  if (existing.length > 0) {
    throw new HttpError(409, "this candidate has already applied to this role");
  }
}

export async function beforeCreate(input: CreateApplication, ctx: HookContext): Promise<CreateApplication> {
  await requireParents(ctx.db, input.openingId, input.candidateId);
  await requireNoLiveApplication(ctx.db, input.openingId, input.candidateId);
  return input;
}

export async function beforeUpdate(row: Application, change: Change<UpdateApplication>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const openingId = change.input.openingId ?? row.openingId;
  const candidateId = change.input.candidateId ?? row.candidateId;
  if (openingId === row.openingId && candidateId === row.candidateId) return;
  const opening = await requireParents(ctx.db, openingId, candidateId);
  if (openingId !== row.openingId && opening.status !== "open") {
    throw new HttpError(409, "applications can only be moved to an open role");
  }
  if (!CLOSED_STAGES.includes(row.stage)) {
    await requireNoLiveApplication(ctx.db, openingId, candidateId, row.id);
  }
}

export async function hire(row: Application, _before: Application, _body: unknown, ctx: HookContext): Promise<Application> {
  const [opening] = await ctx.db.select().from(openings).where(eq(openings.id, row.openingId));
  if (!opening) throw new HttpError(409, "the role no longer exists");
  if (opening.status !== "open") {
    throw new HttpError(409, "you can only hire into a role that is open");
  }
  const hired = await ctx.db
    .select({ id: applications.id })
    .from(applications)
    .where(and(eq(applications.openingId, row.openingId), eq(applications.stage, "hired")));
  if (hired.length >= opening.headcount) {
    await ctx.db.update(openings).set({ status: "filled" }).where(eq(openings.id, opening.id));
  }
  return row;
}
