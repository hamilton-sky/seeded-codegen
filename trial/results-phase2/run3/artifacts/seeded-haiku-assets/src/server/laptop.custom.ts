// Hand-written rules for Laptop: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: status. The generated tests assert these fields for presence and type only.
import { and, count, eq, inArray, ne } from "drizzle-orm";
import { laptops, type Laptop } from "../db/laptop-schema.ts";
import { people } from "../db/person-schema.ts";
import type { CreateLaptop, UpdateLaptop } from "../shared/laptop.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

const SERIAL = /^[A-Za-z0-9]+$/;

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Laptops a person holds now: with them, or in repair from them. */
async function countHeld(ctx: HookContext, personId: string, exceptId?: string): Promise<number> {
  const conds = [eq(laptops.assignedToId, personId), inArray(laptops.status, ["assigned", "repair"])];
  if (exceptId !== undefined) conds.push(ne(laptops.id, exceptId));
  const rows = await ctx.db.select({ n: count() }).from(laptops).where(and(...conds));
  return Number(rows[0]?.n ?? 0);
}

async function assertPerson(ctx: HookContext, personId: string): Promise<void> {
  const rows = await ctx.db.select({ id: people.id }).from(people).where(eq(people.id, personId));
  if (rows.length === 0) throw new HttpError(400, "Assigned to names no person we know");
}

/** Keeps the holder's stored laptopCount equal to the laptops they hold. */
async function refreshCount(ctx: HookContext, personId: string): Promise<void> {
  const n = await countHeld(ctx, personId);
  await ctx.db.update(people).set({ laptopCount: n }).where(eq(people.id, personId));
}

/**
 * Runs on POST /laptops after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateLaptop, ctx: HookContext): Promise<CreateLaptop> {
  if (!SERIAL.test(input.serial)) throw new HttpError(400, "Serial number must be letters and digits only");
  if (input.purchasedOn > today()) throw new HttpError(400, "Purchased on can't be in the future");
  if (input.assignedToId !== undefined) {
    await assertPerson(ctx, input.assignedToId);
    if ((await countHeld(ctx, input.assignedToId)) >= 2) throw new HttpError(409, "A person can hold at most 2 laptops");
  }
  return input;
}

/**
 * Runs on POST /laptops after the insert, with the stored row. Sets the status the holder implies (the status
 * is server-set, so it cannot come from the body) and refreshes the holder's laptop count.
 */
export async function afterCreate(row: Laptop, ctx: HookContext): Promise<void> {
  const status: "assigned" | "in-stock" = row.assignedToId ? "assigned" : "in-stock";
  if (row.status !== status) await ctx.db.update(laptops).set({ status }).where(eq(laptops.id, row.id));
  if (row.assignedToId) await refreshCount(ctx, row.assignedToId);
}

/**
 * Runs on PATCH /laptops/:id after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written.
 */
export async function beforeUpdate(row: Laptop, change: Change<UpdateLaptop>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (row.status === "retired") throw new HttpError(409, "A retired laptop can't be changed");
  const input = change.input;
  if (input.purchasedOn !== undefined && input.purchasedOn > today()) {
    throw new HttpError(400, "Purchased on can't be in the future");
  }
  if (input.serial !== undefined && !SERIAL.test(input.serial)) {
    throw new HttpError(400, "Serial number must be letters and digits only");
  }
  const next = input.assignedToId;
  if (next !== undefined && next !== row.assignedToId) {
    if (row.status === "repair") throw new HttpError(409, "A laptop in repair can't be given to anyone");
    await assertPerson(ctx, next);
    if ((await countHeld(ctx, next, row.id)) >= 2) throw new HttpError(409, "A person can hold at most 2 laptops");
  }
}

/**
 * Runs on PATCH /laptops/:id after the write, with the stored row and the row before. Moves a laptop between
 * in stock and assigned as its holder changes, and refreshes both holders' laptop counts.
 */
export async function afterUpdate(row: Laptop, before: Laptop, ctx: HookContext): Promise<void> {
  if (row.status === "in-stock" || row.status === "assigned") {
    const status: "assigned" | "in-stock" = row.assignedToId ? "assigned" : "in-stock";
    if (status !== row.status) await ctx.db.update(laptops).set({ status }).where(eq(laptops.id, row.id));
  }
  const holders = new Set([before.assignedToId, row.assignedToId].filter((h): h is string => !!h));
  for (const h of holders) await refreshCount(ctx, h);
}

/**
 * Runs on DELETE /laptops/:id with the current row, before the delete. Only a retired laptop may be deleted.
 */
export async function beforeDelete(row: Laptop, _ctx: HookContext): Promise<void> {
  if (row.status !== "retired") throw new HttpError(409, "Only a retired laptop can be deleted");
}

/**
 * The effect of the transition POST /laptops/:id/repaired (repair -> assigned): runs after the row moved, in the same
 * transaction. A laptop that came back with nobody goes to stock; one that came back with its holder stays assigned.
 */
export async function repaired(row: Laptop, _before: Laptop, _body: unknown, ctx: HookContext): Promise<Laptop> {
  const status: "assigned" | "in-stock" = row.assignedToId ? "assigned" : "in-stock";
  if (row.status === status) return row;
  const rows = await ctx.db.update(laptops).set({ status }).where(eq(laptops.id, row.id)).returning();
  return rows[0] ?? row;
}
