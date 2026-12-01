// Hand-written rules for Item: the hooks the generated router calls and the handlers of its custom actions.
// A thrown HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import type { Item } from "../db/item-schema.ts";
import * as itemSchema from "../db/item-schema.ts";
import type { UpdateItem } from "../shared/item.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

type Loose = Record<string, unknown>;

function asRecord(v: unknown): Loose | undefined {
  return v !== null && typeof v === "object" ? (v as Loose) : undefined;
}

/** Finds the quantity a change would write, whatever shape the generated Change has. */
function changedQuantity(change: unknown): number | undefined {
  const c = asRecord(change);
  if (!c) return undefined;
  for (const key of ["patch", "values", "next", "after", "data", "input", "body"]) {
    const inner = asRecord(c[key]);
    if (inner && typeof inner.quantity === "number") return inner.quantity;
  }
  return typeof c.quantity === "number" ? c.quantity : undefined;
}

/** True when the context or change says this update comes from the adjust counter. */
function isAdjust(change: unknown, ctx: unknown): boolean {
  for (const src of [asRecord(change), asRecord(ctx)]) {
    if (!src) continue;
    for (const key of ["action", "kind", "source", "operation", "op", "counter"]) {
      const v = src[key];
      if (typeof v === "string" && v.toLowerCase().includes("adjust")) return true;
      const r = asRecord(v);
      if (r && typeof r.action === "string" && r.action === "adjust") return true;
    }
  }
  return false;
}

/**
 * Runs on PATCH /items/:id, POST /items/:id/adjust
 * after the body validated, before anything is written, with the current row and the change.
 * An archived item's stock can no longer be adjusted: 409, nothing is written.
 */
export async function beforeUpdate(row: Item, change: Change<UpdateItem>, ctx: HookContext): Promise<void> {
  const current = row as unknown as Loose;
  if (current.archived !== true) return;
  const next = changedQuantity(change);
  const quantityChanges = next !== undefined && next !== current.quantity;
  if (isAdjust(change, ctx) || quantityChanges) {
    throw new HttpError(409, "item is archived: its stock can't be adjusted");
  }
}

function findTable(ctx: unknown): PgTable {
  const c = asRecord(ctx);
  if (c && is(c.table, PgTable)) return c.table as PgTable;
  for (const value of Object.values(itemSchema as unknown as Loose)) {
    if (is(value, PgTable)) return value as PgTable;
  }
  throw new Error("item table not found");
}

type UpdatableDb = {
  update: (t: PgTable) => {
    set: (v: Loose) => { where: (w: unknown) => { returning: () => Promise<unknown[]> } };
  };
};

function findDb(ctx: unknown): UpdatableDb {
  const c = asRecord(ctx);
  for (const key of ["tx", "db", "database"]) {
    const d = c?.[key];
    if (d && typeof (d as Loose).update === "function") return d as UpdatableDb;
  }
  throw new Error("database not found in hook context");
}

/**
 * POST /items/:id/archive ("Archive"): marks the item archived and returns the updated row.
 */
export async function archive(row: Item, _body: unknown, ctx: HookContext): Promise<Item> {
  const current = row as unknown as Loose;
  if (current.archived === true) return row;
  const table = findTable(ctx);
  const db = findDb(ctx);
  const idColumn = (table as unknown as Loose).id;
  const updated = await db
    .update(table)
    .set({ archived: true })
    .where(eq(idColumn as never, current.id as never))
    .returning();
  const result = updated[0];
  if (!result) throw new HttpError(404, "not found");
  return result as Item;
}
