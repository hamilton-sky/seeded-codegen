// Hand-written rules for Person: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit.
import { count, eq } from "drizzle-orm";
import { laptops } from "../db/laptop-schema.ts";
import type { Person } from "../db/person-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/** Runs on DELETE /people/:id: a person who still has a laptop can't be removed. Their seats go with them. */
export async function beforeDelete(row: Person, ctx: HookContext): Promise<void> {
  const rows = await ctx.db.select({ n: count() }).from(laptops).where(eq(laptops.assignedToId, row.id));
  if (Number(rows[0]?.n ?? 0) > 0) throw new HttpError(409, "This person still has a laptop: take it back first");
}
