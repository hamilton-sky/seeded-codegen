// Hand-written rules for Item: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import { items, type Item } from "../db/item-schema.ts";
import type { ReplaceItem, UpdateItem } from "../shared/item.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/**
 * Runs on PUT /items/:id, PATCH /items/:id, POST /items/:id/adjust
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Item, change: Change<ReplaceItem | UpdateItem>, _ctx: HookContext): Promise<void> {
  // An archived item's stock is frozen: no stock adjustment is accepted.
  if (change.op === "counter" && row.archived) {
    throw new HttpError(409, "item is archived; its stock cannot be adjusted");
  }
}

/**
 * POST /items/:id/archive ("Archive"): runs with the row (404 before this when there is none),
 * the request body and the context (ctx.db is the transaction the action runs in; a throw undoes its writes);
 * the response is the row it returns.
 */
export async function archive(row: Item, _body: unknown, ctx: HookContext): Promise<Item> {
  // Only an item that is no longer stocked may be archived.
  if (row.quantity > 0) {
    throw new HttpError(409, "item is still stocked; adjust its quantity to 0 before archiving");
  }
  const [updated] = await ctx.db
    .update(items)
    .set({ archived: true })
    .where(eq(items.id, row.id))
    .returning();
  if (!updated) {
    throw new HttpError(404, "not found");
  }
  return updated;
}
