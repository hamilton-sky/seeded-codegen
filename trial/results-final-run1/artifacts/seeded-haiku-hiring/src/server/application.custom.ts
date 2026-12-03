// Hand-written rules for Application: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { and, count, eq, notInArray } from "drizzle-orm";
import { applications, type Application } from "../db/application-schema.ts";
import { openings } from "../db/opening-schema.ts";
import type { CreateApplication } from "../shared/application.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on POST /applications after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 *
 * Rule: a candidate applies to a role only once, unless their earlier application there was rejected or withdrawn.
 */
export async function beforeCreate(input: CreateApplication, ctx: HookContext): Promise<CreateApplication> {
  const [earlier] = await ctx.db
    .select({ id: applications.id })
    .from(applications)
    .where(
      and(
        eq(applications.openingId, input.openingId),
        eq(applications.candidateId, input.candidateId),
        notInArray(applications.stage, ["rejected", "withdrawn"]),
      ),
    )
    .limit(1);
  if (earlier) {
    throw new HttpError(409, "this candidate already has an application for this role");
  }
  return input;
}

/**
 * The effect of the transition POST /applications/:id/hire (offer -> hired): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 *
 * Rules: hires go only into a role that is still open; when the hires reach the role's headcount, the role fills itself.
 */
export async function hire(row: Application, _before: Application, _body: unknown, ctx: HookContext): Promise<Application> {
  const [opening] = await ctx.db.select().from(openings).where(eq(openings.id, row.openingId));
  if (!opening) {
    throw new HttpError(409, "the application's role does not exist");
  }
  if (opening.status !== "open") {
    throw new HttpError(409, "you can only hire into a role that is still open");
  }
  const [hired] = await ctx.db
    .select({ n: count() })
    .from(applications)
    .where(and(eq(applications.openingId, opening.id), eq(applications.stage, "hired")));
  if (hired && hired.n >= opening.headcount) {
    await ctx.db.update(openings).set({ status: "filled" }).where(eq(openings.id, opening.id));
  }
  return row;
}
