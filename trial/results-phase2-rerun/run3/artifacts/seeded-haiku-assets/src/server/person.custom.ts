// Hand-written rules for Person: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import { count, eq } from "drizzle-orm";
import { laptops } from "../db/laptop-schema.ts";
import type { Person } from "../db/person-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on DELETE /people/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 */
export async function beforeDelete(row: Person, ctx: HookContext): Promise<void> {
  // Someone who still has a laptop can't be removed (their software seats go with them, by the ref's cascade).
  const [counted] = await ctx.db.select({ n: count() }).from(laptops).where(eq(laptops.assignedToId, row.id));
  const n = Number(counted?.n ?? 0);
  if (n > 0) throw new HttpError(409, "This person still has a laptop: take it back first");
}
