// Hand-written rules for Laptop: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit.
import { and, count, eq, ne } from "drizzle-orm";
import { laptops, type Laptop } from "../db/laptop-schema.ts";
import { people } from "../db/person-schema.ts";
import type { CreateLaptop, UpdateLaptop } from "../shared/laptop.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

const MAX_LAPTOPS_PER_PERSON = 2;

/** A person id that names nobody is refused, as the request says. */
async function requireKnownPerson(personId: string, ctx: HookContext): Promise<void> {
  const rows = await ctx.db.select({ id: people.id }).from(people).where(eq(people.id, personId));
  if (rows.length === 0) throw new HttpError(400, "Assigned to must be a person we know");
}

/** Refuses a third laptop for one person. `exceptLaptopId` leaves out the row being changed. */
async function requireRoomForPerson(personId: string, exceptLaptopId: string | undefined, ctx: HookContext): Promise<void> {
  const holds = exceptLaptopId
    ? and(eq(laptops.assignedToId, personId), ne(laptops.id, exceptLaptopId))
    : eq(laptops.assignedToId, personId);
  const rows = await ctx.db.select({ n: count() }).from(laptops).where(holds);
  if (Number(rows[0]?.n ?? 0) >= MAX_LAPTOPS_PER_PERSON) throw new HttpError(409, "Nobody may have more than two laptops");
}

/** Moves the status. The status is server-set, so only the rules here move it. */
async function setStatus(laptopId: string, status: string, ctx: HookContext): Promise<void> {
  await ctx.db.update(laptops).set({ status }).where(eq(laptops.id, laptopId));
}

/**
 * Runs on POST /laptops after the body validated, before the insert. A laptop given to someone at once is assigned,
 * not in stock. The person must exist and may hold at most two laptops.
 */
export async function beforeCreate(input: CreateLaptop, ctx: HookContext): Promise<CreateLaptop> {
  if (!input.assignedToId) return input;
  await requireKnownPerson(input.assignedToId, ctx);
  await requireRoomForPerson(input.assignedToId, undefined, ctx);
  return { ...input, status: "assigned" } as CreateLaptop;
}

/**
 * Runs on PATCH /laptops/:id before anything is written. A retired laptop is kept as it is. Giving a laptop out
 * moves it in stock to assigned; taking it back moves an assigned laptop to in stock; a laptop in repair takes no one.
 */
export async function beforeUpdate(row: Laptop, change: Change<UpdateLaptop>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (row.status === "retired") throw new HttpError(409, "A retired laptop can't be changed");
  const sent = change.input.assignedToId;
  if (sent === undefined) return;
  const next = sent || null;
  const current = row.assignedToId || null;
  if (next === current) return;
  if (next === null) {
    if (row.status === "assigned") await setStatus(row.id, "in-stock", ctx);
    return;
  }
  if (row.status === "repair") throw new HttpError(409, "A laptop in repair can't be given to anyone");
  await requireKnownPerson(next, ctx);
  await requireRoomForPerson(next, row.id, ctx);
  if (row.status === "in-stock") await setStatus(row.id, "assigned", ctx);
}

/** Runs on DELETE /laptops/:id: only a retired laptop may be deleted. */
export async function beforeDelete(row: Laptop, _ctx: HookContext): Promise<void> {
  if (row.status !== "retired") throw new HttpError(409, "Only a retired laptop can be deleted");
}

/**
 * The effect of POST /laptops/:id/repaired (repair -> in-stock). A laptop that came back goes back to the person who
 * had it; one that had nobody goes to stock.
 */
export async function repaired(row: Laptop, _before: Laptop, _body: unknown, ctx: HookContext): Promise<Laptop> {
  const status = row.assignedToId ? "assigned" : "in-stock";
  const rows = await ctx.db.update(laptops).set({ status }).where(eq(laptops.id, row.id)).returning();
  const updated = rows[0];
  if (!updated) throw new HttpError(409, "The laptop is gone");
  return updated;
}
