// Hand-written rules for Laptop: the hooks the generated router calls and the handlers of its custom actions.
// hookSets: status. The generated tests assert these fields for presence and type only.
//
// Rules kept here:
// - the purchase day may not be in the future (400);
// - assignedToId must name a person (400); setting it gives the laptop to them (status assigned), clearing it
//   takes it back (status in-stock);
// - a laptop in repair or retired can't be given to anyone (409); a retired laptop can't be changed (409);
// - back from repair a laptop goes to the person it was with, else to stock;
// - only a retired laptop may be deleted (409);
// - each person's laptopCount is kept equal to the laptops they hold.
import { count, eq } from "drizzle-orm";
import { laptops, type Laptop } from "../db/laptop-schema.ts";
import { people } from "../db/person-schema.ts";
import type { CreateLaptop, UpdateLaptop } from "../shared/laptop.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function checkPurchase(purchasedOn: unknown): void {
  if (typeof purchasedOn === "string" && purchasedOn > today()) {
    throw new HttpError(400, "Purchased on can't be in the future");
  }
}

async function requirePerson(db: Tx, id: string): Promise<void> {
  const found = await db.select({ id: people.id }).from(people).where(eq(people.id, id));
  if (found.length === 0) throw new HttpError(400, `There is no person with id ${id}`);
}

/** Sets each named person's laptopCount to the number of laptops they hold. */
async function recount(db: Tx, ids: (string | null | undefined)[]): Promise<void> {
  const unique = [...new Set(ids.filter((v): v is string => typeof v === "string" && v !== ""))];
  for (const id of unique) {
    const [r] = await db.select({ n: count() }).from(laptops).where(eq(laptops.assignedToId, id));
    await db.update(people).set({ laptopCount: Number(r?.n ?? 0) }).where(eq(people.id, id));
  }
}

async function setStatus(db: Tx, id: string, status: string): Promise<Laptop> {
  const [row] = await db.update(laptops).set({ status }).where(eq(laptops.id, id)).returning();
  return row as Laptop;
}

/** The status an in-stock or assigned laptop has for who holds it. */
function holdingStatus(assignedToId: string | null | undefined): string {
  return assignedToId ? "assigned" : "in-stock";
}

export async function beforeCreate(input: CreateLaptop, ctx: HookContext): Promise<CreateLaptop> {
  checkPurchase(input.purchasedOn);
  const to = (input as { assignedToId?: string | null }).assignedToId;
  if (to) await requirePerson(ctx.db, to);
  return input;
}

export async function afterCreate(row: Laptop, ctx: HookContext): Promise<void> {
  const want = holdingStatus(row.assignedToId);
  if (row.status !== want) await setStatus(ctx.db, row.id, want);
  await recount(ctx.db, [row.assignedToId]);
}

export async function beforeUpdate(row: Laptop, change: Change<UpdateLaptop>, ctx: HookContext): Promise<void> {
  if (row.status === "retired") throw new HttpError(409, "A retired laptop is kept as it is and can't be changed");
  if (change.op === "counter") return;
  const input = change.input as Record<string, unknown>;
  if ("purchasedOn" in input) checkPurchase(input.purchasedOn);
  if ("assignedToId" in input) {
    const next = (input.assignedToId ?? null) as string | null;
    if (next !== null && next !== row.assignedToId) {
      if (row.status === "repair") throw new HttpError(409, "A laptop in repair can't be given to anyone");
      await requirePerson(ctx.db, next);
    }
  }
}

export async function afterUpdate(row: Laptop, before: Laptop, ctx: HookContext): Promise<void> {
  if (row.status === "in-stock" || row.status === "assigned") {
    const want = holdingStatus(row.assignedToId);
    if (row.status !== want) await setStatus(ctx.db, row.id, want);
  }
  await recount(ctx.db, [before.assignedToId, row.assignedToId]);
}

export async function beforeDelete(row: Laptop, _ctx: HookContext): Promise<void> {
  if (row.status !== "retired") throw new HttpError(409, "Only a retired laptop can be deleted");
}

/** repair -> in-stock: back to the person it was with, or to stock if it had nobody. */
export async function repaired(row: Laptop, _before: Laptop, _body: unknown, ctx: HookContext): Promise<Laptop> {
  const want = holdingStatus(row.assignedToId);
  const moved = want === row.status ? row : await setStatus(ctx.db, row.id, want);
  await recount(ctx.db, [row.assignedToId]);
  return moved;
}
