// Hand-written rules for Booking: the hooks the generated router calls and the handlers of its custom actions.
// The booking target's rules (targets/booking/requests.md), which the spec cannot express: dates written
// YYYY-MM-DD with the end after the start, a status only the server sets, no overlap with an active booking of the
// same room, and cancelling.
import { and, eq, gt, lt } from "drizzle-orm";
import { bookings, type Booking } from "../db/booking-schema.ts";
import type { CreateBooking } from "../shared/booking.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/** Whether `value` is a calendar date written YYYY-MM-DD (2031-02-30 is not one). */
function isDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/**
 * Runs on POST /bookings after the body validated, before the insert. Refuses dates that are not YYYY-MM-DD and an
 * end that is not after the start (400), and a booking overlapping an active booking of the same room (409). A
 * client `status` is ignored: every new booking is active. Dates in YYYY-MM-DD order as strings, so they are compared
 * as strings: two bookings overlap when each starts before the other ends.
 */
export async function beforeCreate(input: CreateBooking, ctx: HookContext): Promise<CreateBooking> {
  if (!isDate(input.start)) throw new HttpError(400, "start must be a date written YYYY-MM-DD");
  if (!isDate(input.end)) throw new HttpError(400, "end must be a date written YYYY-MM-DD");
  if (input.end <= input.start) throw new HttpError(400, "end must be after start");
  const [clash] = await ctx.db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.roomId, input.roomId), eq(bookings.status, "active"), lt(bookings.start, input.end), gt(bookings.end, input.start)))
    .limit(1);
  if (clash) throw new HttpError(409, "the room is already booked for some of these dates");
  return { ...input, status: "active" };
}

/** POST /bookings/:id/cancel: marks an active booking cancelled and answers the stored row; a cancelled one is 409. */
export async function cancel(row: Booking, _body: unknown, ctx: HookContext): Promise<Booking> {
  if (row.status === "cancelled") throw new HttpError(409, "the booking is already cancelled");
  const [updated] = await ctx.db
    .update(bookings)
    .set({ status: "cancelled" })
    .where(and(eq(bookings.id, row.id), eq(bookings.status, "active")))
    .returning();
  if (!updated) throw new HttpError(409, "the booking is already cancelled");
  return updated;
}
