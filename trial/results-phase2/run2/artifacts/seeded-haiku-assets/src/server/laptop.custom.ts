// Hand-written rules for Laptop: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: status. The generated tests assert these fields for presence and type only.
import { and, count, eq, ne } from "drizzle-orm";
import { laptops } from "../db/laptop-schema.ts";
import type { Laptop } from "../db/laptop-schema.ts";
import { people } from "../db/person-schema.ts";
import type { CreateLaptop, UpdateLaptop } from "../shared/laptop.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

/** The most laptops one person may hold at a time. */
const MAX_LAPTOPS_PER_PERSON = 2;

/** How many laptops a person holds (in any status: a laptop in repair still belongs to its person). */
async function heldBy(tx: Tx, personId: string, except?: string): Promise<number> {
  const [row] = await tx
    .select({ n: count() })
    .from(laptops)
    .where(and(eq(laptops.assignedToId, personId), except ? ne(laptops.id, except) : undefined));
  return row?.n ?? 0;
}

/** A laptop may be given to this person: they exist and hold fewer than the maximum. */
async function checkCanHold(tx: Tx, personId: string, except?: string): Promise<void> {
  const [p] = await tx.select({ id: people.id }).from(people).where(eq(people.id, personId)).limit(1);
  if (!p) throw new HttpError(400, "Assigned to must be a person on the list");
  if ((await heldBy(tx, personId, except)) >= MAX_LAPTOPS_PER_PERSON) {
    throw new HttpError(409, "A person can hold at most two laptops");
  }
}

/** Keeps the person's laptopCount in step with the laptops they hold. */
async function recount(tx: Tx, personId: string): Promise<void> {
  const n = await heldBy(tx, personId);
  await tx.update(people).set({ laptopCount: n }).where(eq(people.id, personId));
}

/**
 * Runs on POST /laptops after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateLaptop, ctx: HookContext): Promise<CreateLaptop> {
  if (input.assignedToId) await checkCanHold(ctx.db, input.assignedToId);
  return input;
}

/**
 * Runs on POST /laptops after the insert, with the stored row. For follow-up work, such as settling a field
 * only the server sets: the response is the row as stored after this hook, read again. An error thrown here
 * answers the request with it and undoes the insert: the hook and the insert run in one transaction (ctx.db).
 */
export async function afterCreate(row: Laptop, ctx: HookContext): Promise<void> {
  if (row.assignedToId) {
    if (row.status === "in-stock") {
      await ctx.db.update(laptops).set({ status: "assigned" }).where(eq(laptops.id, row.id));
    }
    await recount(ctx.db, row.assignedToId);
  }
}

/**
 * Runs on PATCH /laptops/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Laptop, change: Change<UpdateLaptop>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (row.status === "retired") throw new HttpError(409, "A retired laptop can't be changed");

  const input = change.input;
  // A PUT that leaves assignedToId out takes the laptop back; a PATCH that leaves it out keeps it.
  const next: string | null =
    change.op === "replace" || "assignedToId" in input ? (input.assignedToId ?? null) : row.assignedToId;

  if (next !== null && next !== row.assignedToId) {
    if (row.status === "repair") throw new HttpError(409, "A laptop in repair can't be given to anyone");
    await checkCanHold(ctx.db, next, row.id);
  }
}

/**
 * Runs on PATCH /laptops/:id
 * after the write, with the stored row and the row before. For follow-up work.
 * An error thrown here answers the request with it and undoes the write: the hook and the write run in one
 * transaction (ctx.db).
 */
export async function afterUpdate(row: Laptop, before: Laptop, ctx: HookContext): Promise<void> {
  // Given out: in stock -> assigned. Taken back: assigned -> in stock. Repair and retired keep their status.
  let status = row.status;
  if (row.assignedToId && row.status === "in-stock") status = "assigned";
  if (!row.assignedToId && row.status === "assigned") status = "in-stock";
  if (status !== row.status) {
    await ctx.db.update(laptops).set({ status }).where(eq(laptops.id, row.id));
  }

  if (before.assignedToId !== row.assignedToId) {
    if (before.assignedToId) await recount(ctx.db, before.assignedToId);
    if (row.assignedToId) await recount(ctx.db, row.assignedToId);
  }
}

/**
 * Runs on DELETE /laptops/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 */
export async function beforeDelete(row: Laptop, _ctx: HookContext): Promise<void> {
  if (row.status !== "retired") throw new HttpError(409, "Only a retired laptop can be deleted");
}

/**
 * The effect of the transition POST /laptops/:id/repaired (repair -> in-stock): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function repaired(row: Laptop, _before: Laptop, _body: unknown, ctx: HookContext): Promise<Laptop> {
  // Back to the person it was with, or to stock when it had nobody.
  const status = row.assignedToId ? "assigned" : "in-stock";
  const [updated] = await ctx.db.update(laptops).set({ status }).where(eq(laptops.id, row.id)).returning();
  if (!updated) throw new HttpError(404, "Laptop not found");
  return updated;
}
