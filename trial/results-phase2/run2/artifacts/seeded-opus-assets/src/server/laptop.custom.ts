// Hand-written rules for Laptop: who has it, the two-laptop limit, the state the assignment implies, and the
// people's laptop counts. A thrown HttpError(status, message) answers that status with {"error": message}.
import { and, eq, ne, count } from "drizzle-orm";
import type { Laptop } from "../db/laptop-schema.ts";
import { laptops } from "../db/laptop-schema.ts";
import { people } from "../db/person-schema.ts";
import type { CreateLaptop, UpdateLaptop } from "../shared/laptop.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const MAX_LAPTOPS = 2;

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function checkPurchase(purchasedOn: string | undefined): void {
  if (purchasedOn !== undefined && purchasedOn > today()) {
    throw new HttpError(400, "The purchase date can't be in the future");
  }
}

/** Refuses an unknown person (400) and a person who already has two laptops (409). */
async function checkAssignee(tx: Tx, personId: string, exceptLaptopId?: string): Promise<void> {
  const found = await tx.select({ id: people.id }).from(people).where(eq(people.id, personId));
  if (found.length === 0) throw new HttpError(400, "There is no person with that id");
  const where = exceptLaptopId
    ? and(eq(laptops.assignedToId, personId), ne(laptops.id, exceptLaptopId))
    : eq(laptops.assignedToId, personId);
  const rows = await tx.select({ n: count() }).from(laptops).where(where);
  const n = Number(rows[0]?.n ?? 0);
  if (n >= MAX_LAPTOPS) throw new HttpError(409, "This person already has two laptops");
}

/** Sets a person's laptopCount to the number of laptops they have. */
async function recount(tx: Tx, personId: string | null | undefined): Promise<void> {
  if (!personId) return;
  const rows = await tx.select({ n: count() }).from(laptops).where(eq(laptops.assignedToId, personId));
  const n = Number(rows[0]?.n ?? 0);
  await tx.update(people).set({ laptopCount: n }).where(eq(people.id, personId));
}

export async function beforeCreate(input: CreateLaptop, ctx: HookContext): Promise<CreateLaptop> {
  checkPurchase(input.purchasedOn);
  const assignee = (input as { assignedToId?: string | null }).assignedToId;
  if (assignee) await checkAssignee(ctx.db, assignee);
  return input;
}

export async function afterCreate(row: Laptop, ctx: HookContext): Promise<void> {
  const status = row.assignedToId ? "assigned" : "in-stock";
  if (row.status !== status) await ctx.db.update(laptops).set({ status }).where(eq(laptops.id, row.id));
  await recount(ctx.db, row.assignedToId);
}

export async function beforeUpdate(row: Laptop, change: Change<UpdateLaptop>, ctx: HookContext): Promise<void> {
  if (row.status === "retired") throw new HttpError(409, "A retired laptop can't be changed");
  if (change.op === "counter") return;
  const input = change.input as UpdateLaptop & { assignedToId?: string | null };
  checkPurchase(input.purchasedOn);
  if (!("assignedToId" in input) && change.op !== "replace") return;
  const next = input.assignedToId ?? null;
  if (next && next !== row.assignedToId) {
    if (row.status === "repair") throw new HttpError(409, "A laptop in repair can't be given to anyone");
    await checkAssignee(ctx.db, next, row.id);
  }
}

export async function afterUpdate(row: Laptop, before: Laptop, ctx: HookContext): Promise<void> {
  let status = row.status;
  if (row.status === "in-stock" || row.status === "assigned") status = row.assignedToId ? "assigned" : "in-stock";
  if (status !== row.status) await ctx.db.update(laptops).set({ status }).where(eq(laptops.id, row.id));
  if (before.assignedToId !== row.assignedToId) {
    await recount(ctx.db, before.assignedToId);
    await recount(ctx.db, row.assignedToId);
  }
}

export async function beforeDelete(row: Laptop, _ctx: HookContext): Promise<void> {
  if (row.status !== "retired") throw new HttpError(409, "Only a retired laptop can be deleted");
}

/** Back from repair: to the person who had it, or to stock if it had nobody. */
export async function repaired(row: Laptop, _before: Laptop, _body: unknown, ctx: HookContext): Promise<Laptop> {
  const status = row.assignedToId ? "assigned" : "in-stock";
  const moved = await ctx.db.update(laptops).set({ status }).where(eq(laptops.id, row.id)).returning();
  return moved[0] ?? { ...row, status };
}
