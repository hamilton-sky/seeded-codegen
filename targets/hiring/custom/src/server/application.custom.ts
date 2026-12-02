// Hand-written rules for Application: the rules that cross rows, which the spec cannot express. The spec holds the
// rest: the stages and their moves (an offer needs two passing interviews), who may move an application, applying only
// to an open opening, interviews only until an offer, and the counts.
import { and, eq, notInArray } from "drizzle-orm";
import { applications, type Application } from "../db/application-schema.ts";
import type { CreateApplication } from "../shared/application.ts";
import { openings } from "../db/opening-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/** One live application per candidate per opening: another is a 409 until the earlier one is rejected or withdrawn. */
export async function beforeCreate(input: CreateApplication, ctx: HookContext): Promise<CreateApplication> {
  const [live] = await ctx.db
    .select({ id: applications.id })
    .from(applications)
    .where(and(eq(applications.candidateId, input.candidateId), eq(applications.openingId, input.openingId), notInArray(applications.stage, ["rejected", "withdrawn"])))
    .limit(1);
  if (live) throw new HttpError(409, "this candidate already has a live application for this opening");
  return input;
}

/**
 * hire (offer -> hired): only into an opening that is still open (409 otherwise, and the move is undone). Once the
 * opening has as many hires as its headcount, it is filled.
 */
export async function hire(row: Application, _before: Application, _body: unknown, ctx: HookContext): Promise<Application> {
  const [opening] = await ctx.db.select().from(openings).where(eq(openings.id, row.openingId));
  if (!opening) throw new HttpError(404, "Opening not found");
  if (opening.status !== "open") throw new HttpError(409, `the opening is ${opening.status}; hire only into an open opening`);
  const hired = await ctx.db.select({ id: applications.id }).from(applications).where(and(eq(applications.openingId, opening.id), eq(applications.stage, "hired")));
  if (hired.length >= opening.headcount) await ctx.db.update(openings).set({ status: "filled" }).where(eq(openings.id, opening.id));
  return row;
}
