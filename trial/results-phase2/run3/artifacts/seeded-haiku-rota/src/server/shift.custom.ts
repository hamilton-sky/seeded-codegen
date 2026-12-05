// Hand-written rules for Shift: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: spotsLeft. The generated tests assert these fields for presence and type only.
import { and, eq } from "drizzle-orm";
import { shifts, type Shift } from "../db/shift-schema.ts";
import { signups } from "../db/signup-schema.ts";
import type { CreateShift, UpdateShift } from "../shared/shift.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

const MAX_SHIFT_MS = 12 * 60 * 60 * 1000;

function ms(v: unknown): number {
  return Date.parse(String(v));
}

/** Times: the end after the start, and at most 12 hours apart. */
function checkTimes(startsAt: unknown, endsAt: unknown): void {
  const s = ms(startsAt);
  const e = ms(endsAt);
  if (!(e > s)) throw new HttpError(400, "Ends at must be after starts at");
  if (e - s > MAX_SHIFT_MS) throw new HttpError(400, "A shift can be at most 12 hours long");
}

/** Sign-ups on the shift that still count. */
async function confirmedCount(ctx: HookContext, shiftId: string): Promise<number> {
  const rows = await ctx.db
    .select({ id: signups.id })
    .from(signups)
    .where(and(eq(signups.shiftId, shiftId), eq(signups.status, "confirmed")));
  return rows.length;
}

/**
 * Runs on POST /shifts after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateShift, _ctx: HookContext): Promise<CreateShift> {
  checkTimes(input.startsAt, input.endsAt);
  if (ms(input.startsAt) < Date.now()) throw new HttpError(400, "A new shift can't start in the past");
  // Nobody is signed up yet: the server keeps the counts, so they start at 0 and the full cap.
  return { ...input, filled: 0, spotsLeft: input.cap } as CreateShift;
}

/**
 * Runs on PATCH /shifts/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Shift, change: Change<UpdateShift>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (row.status === "cancelled") throw new HttpError(409, "A cancelled shift can't be changed");

  const input = change.input;
  const startsAt = input.startsAt ?? row.startsAt;
  const endsAt = input.endsAt ?? row.endsAt;
  const timesMove = ms(startsAt) !== ms(row.startsAt) || ms(endsAt) !== ms(row.endsAt);
  const cap = input.cap ?? row.cap;
  const booked = await confirmedCount(ctx, row.id);

  if (timesMove && booked > 0) throw new HttpError(409, "Times can't change once someone has signed up");
  if (cap < booked) throw new HttpError(409, `Can't take fewer than the ${booked} people already signed up`);
  checkTimes(startsAt, endsAt);

  await ctx.db.update(shifts).set({ spotsLeft: cap - booked }).where(eq(shifts.id, row.id));
}

/**
 * The effect of the transition POST /shifts/:id/cancel (open -> cancelled): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function cancel(row: Shift, _before: Shift, _body: unknown, ctx: HookContext): Promise<Shift> {
  // Cancelling the shift cancels every sign-up on it, and the spots are free again.
  await ctx.db
    .update(signups)
    .set({ status: "cancelled" })
    .where(and(eq(signups.shiftId, row.id), eq(signups.status, "confirmed")));
  const [updated] = await ctx.db
    .update(shifts)
    .set({ filled: 0, spotsLeft: row.cap })
    .where(eq(shifts.id, row.id))
    .returning();
  if (!updated) throw new HttpError(404, "Shift not found");
  return updated;
}
