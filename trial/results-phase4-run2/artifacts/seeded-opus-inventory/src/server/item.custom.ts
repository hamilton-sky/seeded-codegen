// Hand-written rules for Item: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import { items } from "../db/item-schema.ts";
import type { Item } from "../db/item-schema.ts";
import type { UpdateItem } from "../shared/item.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/**
 * Runs on PATCH /items/:id, POST /items/:id/adjust
 * after the body validated, before anything is written, with the current row and the change.
 * An archived item's stock can no longer be adjusted: 409, nothing written.
 */
export async function beforeUpdate(row: Item, change: Change<UpdateItem>, _ctx: HookContext): Promise<void> {
  if (change.op === "counter" && change.action === "adjust" && row.archived) {
    throw new HttpError(409, "item is archived: its stock cannot be adjusted");
  }
}

/**
 * POST /items/:id/archive ("Archive"): marks the item archived and returns the updated row.
 */
export async function archive(row: Item, _body: unknown, ctx: HookContext): Promise<Item> {
  if (row.archived) return row;
  const [updated] = await ctx.db.update(items).set({ archived: true }).where(eq(items.id, row.id)).returning();
  if (!updated) throw new HttpError(404, "not found");
  return updated;
}
