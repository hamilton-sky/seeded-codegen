// Hand-written rules for Application: the one rule that crosses rows, which the spec cannot express. The spec holds the
// rest: the stages and their moves (an offer needs two passing interviews), who may move an application, applying only
// to an open opening, interviews only until an offer, and the counts.
import { and, eq } from "drizzle-orm";
import { applications, type Application } from "../db/application-schema.ts";
import { openings } from "../db/opening-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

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
