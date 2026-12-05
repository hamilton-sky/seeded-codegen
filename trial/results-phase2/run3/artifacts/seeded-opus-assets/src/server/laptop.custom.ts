// Hand-written rules for Laptop: the hooks the generated router calls and the handler of the `repaired` effect.
// hookSets: status. The generated tests assert these fields for presence and type only.
//
// Rules kept here:
// - the purchase day is not in the future (400);
// - assignedToId names an existing person (400); nobody holds more than two laptops (409);
// - a laptop in repair or retired can't be given to anyone (409); a retired laptop can't be changed (409);
// - giving a laptop to someone makes it `assigned`, taking it back puts it `in-stock`;
// - back from repair it goes to its person (`assigned`) or to stock when it had nobody;
// - only a retired laptop can be deleted (409);
// - each person's laptopCount is kept equal to the laptops assigned to them.
import { count, eq } from "drizzle-orm";
import { laptops, type Laptop } from "../db/laptop-schema.ts";
import { people } from "../db/person-schema.ts";
import type { CreateLaptop, UpdateLaptop } from "../shared/laptop.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const MAX_LAPTOPS = 2;

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function checkPurchase(purchasedOn: unknown): void {
  if (typeof purchasedOn === "string" && purchasedOn > today()) {
    throw new HttpError(400, "Purchased on can't be in the future");
  }
}

/** The id the body names, or null when it clears the holder (null or an empty string). */
function holderOf(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

async function laptopsHeldBy(db: Tx, personId: string): Promise<number> {
  const [r] = await db.select({ n: count() }).from(laptops).where(eq(laptops.assignedToId, personId));
  return Number(r?.n ?? 0);
}

/** Refuses a person who does not exist (400) or who already holds two laptops (409). */
async function checkHolder(db: Tx, personId: string): Promise<void> {
  const [p] = await db.select({ id: people.id }).from(people).where(eq(people.id, personId));
  if (!p) throw new HttpError(400, "Assigned to must be an existing person");
  if ((await laptopsHeldBy(db, personId)) >= MAX_LAPTOPS) {
    throw new HttpError(409, `This person already has ${MAX_LAPTOPS} laptops`);
  }
}

async function syncLaptopCount(db: Tx, personId: string | null | undefined): Promise<void> {
  if (!personId) return;
  const n = await laptopsHeldBy(db, personId);
  await db.update(people).set({ laptopCount: n }).where(eq(people.id, personId));
}

export async function beforeCreate(input: CreateLaptop, ctx: HookContext): Promise<CreateLaptop> {
  checkPurchase(input.purchasedOn);
  const holder = holderOf(input.assignedToId);
  if (holder === null) {
    const { assignedToId: _drop, ...rest } = input;
    return rest as CreateLaptop;
  }
  await checkHolder(ctx.db, holder);
  return input;
}

export async function afterCreate(row: Laptop, ctx: HookContext): Promise<void> {
  if (row.assignedToId) {
    if (row.status !== "assigned") {
      await ctx.db.update(laptops).set({ status: "assigned" }).where(eq(laptops.id, row.id));
    }
    await syncLaptopCount(ctx.db, row.assignedToId);
  }
}

export async function beforeUpdate(row: Laptop, change: Change<UpdateLaptop>, ctx: HookContext): Promise<void> {
  if (row.status === "retired") throw new HttpError(409, "A retired laptop can't be changed");
  if (change.op === "counter") return;
  const input = change.input as Record<string, unknown>;
  if (input.purchasedOn !== undefined && input.purchasedOn !== row.purchasedOn) checkPurchase(input.purchasedOn);
  if (!("assignedToId" in input)) return;
  const holder = holderOf(input.assignedToId);
  if (holder !== null && holder !== row.assignedToId) {
    if (row.status === "repair") throw new HttpError(409, "A laptop in repair can't be given to anyone");
    await checkHolder(ctx.db, holder);
  }
  // Give the write the status the new holder means, so the answer to the PATCH already carries it
  // (afterUpdate settles it again in case the router writes only the declared fields).
  if (row.status === "in-stock" || row.status === "assigned") {
    input.status = holder ? "assigned" : "in-stock";
  }
}

export async function afterUpdate(row: Laptop, before: Laptop, ctx: HookContext): Promise<void> {
  let holder = row.assignedToId;
  if (holder !== null && holder.trim() === "") {
    holder = null;
    await ctx.db.update(laptops).set({ assignedToId: null }).where(eq(laptops.id, row.id));
  }
  if (row.status === "in-stock" || row.status === "assigned") {
    const status = holder ? "assigned" : "in-stock";
    if (status !== row.status) await ctx.db.update(laptops).set({ status }).where(eq(laptops.id, row.id));
  }
  if (holder !== before.assignedToId) {
    await syncLaptopCount(ctx.db, before.assignedToId);
    await syncLaptopCount(ctx.db, holder);
  }
}

export async function beforeDelete(row: Laptop, _ctx: HookContext): Promise<void> {
  if (row.status !== "retired") throw new HttpError(409, "Only a retired laptop can be deleted");
}

/** Back from repair: to its person when it has one, else to stock. */
export async function repaired(row: Laptop, _before: Laptop, _body: unknown, ctx: HookContext): Promise<Laptop> {
  const status = row.assignedToId ? "assigned" : "in-stock";
  const [moved] = await ctx.db.update(laptops).set({ status }).where(eq(laptops.id, row.id)).returning();
  return moved ?? { ...row, status };
}
