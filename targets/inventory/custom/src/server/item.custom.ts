// Hand-written rules for Item: the hooks the generated router calls and the handlers of its custom actions.
// The inventory target's archiving requirement (targets/inventory/requests.md), which the spec cannot express:
// an item can be archived, and an archived item's stock cannot be adjusted.
import { eq } from "drizzle-orm";
import { items, type Item } from "../db/item-schema.ts";
import type { CreateItem, UpdateItem } from "../shared/item.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/**
 * Runs on POST /items before the insert. `archived` is only ever set by the archive action, so a client value on
 * create is ignored: every new item starts not archived.
 */
export async function beforeCreate(input: CreateItem, _ctx: HookContext): Promise<CreateItem> {
  return { ...input, archived: false };
}

/**
 * Runs on PATCH /items/:id, POST /items/:id/adjust before anything is written. Refuses a stock adjustment of an
 * archived item as a conflict; nothing else is refused.
 */
export async function beforeUpdate(row: Item, change: Change<UpdateItem>, _ctx: HookContext): Promise<void> {
  if (change.op === "counter" && row.archived) {
    throw new HttpError(409, "the item is archived; its stock cannot be adjusted");
  }
}

/** POST /items/:id/archive: marks the item archived and answers the stored row. */
export async function archive(row: Item, _body: unknown, ctx: HookContext): Promise<Item> {
  const [updated] = await ctx.db.update(items).set({ archived: true }).where(eq(items.id, row.id)).returning();
  if (!updated) throw new HttpError(404, "Item not found");
  return updated;
}
