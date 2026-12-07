// Hand-written rules for Laptop: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: status. The generated tests assert these fields for presence and type only.
import { and, count, eq, ne } from "drizzle-orm";
import { laptops, type Laptop } from "../db/laptop-schema.ts";
import { people } from "../db/person-schema.ts";
import type { CreateLaptop, UpdateLaptop } from "../shared/laptop.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** The holder fields as the body may carry them: a holder id, or null to take the laptop back. */
type Holding = { assignedToId?: string | null; purchasedOn?: string; status?: string };

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function checkNotFuture(purchasedOn: string): void {
  if (purchasedOn > today()) throw new HttpError(400, "Purchased on can't be in the future");
}

/** The holder must be a known person and must not already hold two laptops (not counting this one). */
async function checkHolder(holder: string, exceptLaptopId: string | undefined, ctx: HookContext): Promise<void> {
  const [person] = await ctx.db.select({ id: people.id }).from(people).where(eq(people.id, holder));
  if (!person) throw new HttpError(400, "Assigned to names no person");
  const [counted] = await ctx.db
    .select({ n: count() })
    .from(laptops)
    .where(and(eq(laptops.assignedToId, holder), eq(laptops.status, "assigned"), exceptLaptopId ? ne(laptops.id, exceptLaptopId) : undefined));
  const n = Number(counted?.n ?? 0);
  if (n >= 2) throw new HttpError(409, "Nobody may have more than two laptops");
}

/**
 * Runs on POST /laptops after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateLaptop, ctx: HookContext): Promise<CreateLaptop> {
  const body = input as CreateLaptop & Holding;
  checkNotFuture(body.purchasedOn as string);
  const holder = body.assignedToId ?? null;
  if (holder) await checkHolder(holder, undefined, ctx);
  // A laptop given out at creation is assigned; otherwise it goes to stock. The client's status is never used.
  return { ...body, assignedToId: holder, status: holder ? "assigned" : "in-stock" } as unknown as CreateLaptop;
}

/**
 * Runs on PATCH /laptops/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Laptop, change: Change<UpdateLaptop>, ctx: HookContext): Promise<void> {
  if (row.status === "retired") throw new HttpError(409, "A retired laptop can't be changed");
  if (change.op === "counter") return;
  const input = change.input as Holding;
  if (input.purchasedOn !== undefined) checkNotFuture(input.purchasedOn);
  if (input.assignedToId === undefined) return;

  const next = input.assignedToId;
  if (next === row.assignedToId) return;
  if (row.status === "repair") {
    throw new HttpError(409, "A laptop in repair can't be given to anyone or taken back until it is repaired");
  }
  if (next === null) {
    // Taken back: it goes to stock.
    input.status = "in-stock";
    return;
  }
  await checkHolder(next, row.id, ctx);
  // Given to someone: it is theirs now (a stock laptop becomes assigned; an assigned one changes holder).
  input.status = "assigned";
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
  // Back from repair it goes to its holder if it has one, otherwise to stock.
  const status = row.assignedToId ? "assigned" : "in-stock";
  if (status === row.status) return row;
  const [updated] = await ctx.db.update(laptops).set({ status }).where(eq(laptops.id, row.id)).returning();
  return updated ?? row;
}
