// Hand-written rules for Shift: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: filled, spotsLeft. The generated tests assert these fields for presence and type only.
import { and, eq } from 'drizzle-orm';
import type { Shift } from '../db/shift-schema.ts';
import { shifts } from '../db/shift-schema.ts';
import { signups } from '../db/signup-schema.ts';
import type { CreateShift, UpdateShift } from '../shared/shift.ts';
import { HttpError } from './http.ts';
import type { Change, HookContext } from './hooks.ts';

const TWELVE_HOURS = 12 * 60 * 60 * 1000;

/** A stored or sent time as milliseconds since the epoch. */
function ms(value: unknown): number {
  return new Date(value as string).getTime();
}

/** A shift ends after it starts and lasts at most 12 hours. */
function checkTimes(start: number, end: number): void {
  if (!(end > start)) throw new HttpError(400, 'Ends must be after starts');
  if (end - start > TWELVE_HOURS) throw new HttpError(400, 'A shift can be at most 12 hours long');
}

/**
 * Runs on POST /shifts after the body validated, before the insert. A new shift may not start in the past, must
 * pass the 12-hour and order checks, and starts with every spot open.
 */
export async function beforeCreate(input: CreateShift, _ctx: HookContext): Promise<CreateShift> {
  if (ms(input.startsAt) < Date.now()) throw new HttpError(400, "A new shift can't start in the past");
  checkTimes(ms(input.startsAt), ms(input.endsAt));
  // Nobody has signed up yet, so every spot is open. filled keeps its default of 0.
  const out = { ...input, spotsLeft: input.cap };
  return out;
}

/**
 * Runs on PATCH /shifts/:id after the body validated, before anything is written. A cancelled shift is kept as it is.
 * Once someone has signed up, its times stay put and it can't take fewer people than have signed up. spotsLeft is
 * kept in step with the cap.
 */
export async function beforeUpdate(row: Shift, change: Change<UpdateShift>, ctx: HookContext): Promise<void> {
  if (change.op === 'counter') return;
  const input = change.input;
  if (row.status !== 'open') throw new HttpError(409, "A cancelled shift can't be changed");
  const timesMove =
    (input.startsAt !== undefined && ms(input.startsAt) !== ms(row.startsAt)) ||
    (input.endsAt !== undefined && ms(input.endsAt) !== ms(row.endsAt));
  if (timesMove && row.filled > 0) throw new HttpError(409, "The times of a shift can't change once someone has signed up");
  checkTimes(ms(input.startsAt ?? row.startsAt), ms(input.endsAt ?? row.endsAt));
  const cap = input.cap ?? row.cap;
  if (cap < row.filled) throw new HttpError(409, `A shift can't take fewer people than the ${row.filled} who have signed up`);
  if (input.cap !== undefined) {
    await ctx.db.update(shifts).set({ spotsLeft: cap - row.filled }).where(eq(shifts.id, row.id));
  }
}

/**
 * The effect of POST /shifts/:id/cancel (open -> cancelled): every confirmed sign-up on the shift is cancelled with it,
 * so the shift holds nobody and every spot is open again.
 */
export async function cancel(row: Shift, _before: Shift, _body: unknown, ctx: HookContext): Promise<Shift> {
  await ctx.db
    .update(signups)
    .set({ status: 'cancelled' })
    .where(and(eq(signups.shiftId, row.id), eq(signups.status, 'confirmed')));
  const [updated] = await ctx.db
    .update(shifts)
    .set({ filled: 0, spotsLeft: row.cap })
    .where(eq(shifts.id, row.id))
    .returning();
  if (!updated) throw new Error(`shift ${row.id} is missing during cancel`);
  return updated;
}
