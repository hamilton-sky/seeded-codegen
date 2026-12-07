// Hand-written rules for Person: someone who still has a laptop can't be removed (their seats go with them).
import { eq } from "drizzle-orm";
import { laptops } from "../db/laptop-schema.ts";
import type { Person } from "../db/person-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

export async function beforeDelete(row: Person, ctx: HookContext): Promise<void> {
  const held = await ctx.db.select({ id: laptops.id }).from(laptops).where(eq(laptops.assignedToId, row.id));
  if (held.length > 0) {
    throw new HttpError(409, "This person still has a laptop: take it back before removing them");
  }
}
