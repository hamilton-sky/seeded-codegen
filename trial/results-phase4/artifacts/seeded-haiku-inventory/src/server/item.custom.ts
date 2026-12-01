// Hand-written rules for Item: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import type { Item } from "../db/item-schema.ts";
import type { ReplaceItem, UpdateItem } from "../shared/item.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/**
 * Runs on PUT /items/:id, PATCH /items/:id, POST /items/:id/adjust
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written.
 *
 * Rule: an archived item's stock cannot be adjusted. The adjust route sends a change to the
 * quantity, so a quantity change on an archived row is refused as a conflict (409).
 */
export async function beforeUpdate(row: Item, change: Change<ReplaceItem | UpdateItem>, _ctx: HookContext): Promise<void> {
  const body = ((change as unknown as { body?: unknown }).body ?? change) as Record<string, unknown>;
  if (row.archived && body && typeof body === "object" && "quantity" in body && body.quantity !== undefined) {
    throw new HttpError(409, "item is archived: its stock cannot be adjusted");
  }
}

/**
 * POST /items/:id/archive ("Archive"): runs with the row (404 before this when there is none),
 * the request body and the context; the response is the row it returns.
 */
export async function archive(row: Item, _body: unknown, _ctx: HookContext): Promise<Item> {
  return { ...row, archived: true };
}
