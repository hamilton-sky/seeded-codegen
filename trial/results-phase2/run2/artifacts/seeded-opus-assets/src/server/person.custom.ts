// Hand-written rules for Person: someone who still has a laptop can't be removed.
import { count, eq } from "drizzle-orm";
import type { Person } from "../db/person-schema.ts";
import { laptops } from "../db/laptop-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

export async function beforeDelete(row: Person, ctx: HookContext): Promise<void> {
  const rows = await ctx.db.select({ n: count() }).from(laptops).where(eq(laptops.assignedToId, row.id));
  if (Number(rows[0]?.n ?? 0) > 0) throw new HttpError(409, "This person still has a laptop: take it back first");
}
