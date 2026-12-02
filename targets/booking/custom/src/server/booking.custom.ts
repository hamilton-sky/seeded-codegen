// Hand-written rules for Booking: the one rule that crosses rows, which the spec cannot express. The spec holds the
// rest: YYYY-MM-DD dates (format "date"), a status only the server sets, and cancelling (a state machine:
// active -> cancelled, 409 when already cancelled).
import { and, eq, gt, lt } from "drizzle-orm";
import { bookings } from "../db/booking-schema.ts";
import type { CreateBooking } from "../shared/booking.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on POST /bookings after the body validated (so both dates are YYYY-MM-DD), before the insert. Refuses an end
 * that is not after the start (400), and a booking overlapping an active booking of the same room (409). Dates in
 * YYYY-MM-DD order as strings, so they are compared as strings: two bookings overlap when each starts before the other
 * ends.
 */
export async function beforeCreate(input: CreateBooking, ctx: HookContext): Promise<CreateBooking> {
  if (input.end <= input.start) throw new HttpError(400, "end must be after start");
  const [clash] = await ctx.db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.roomId, input.roomId), eq(bookings.status, "active"), lt(bookings.start, input.end), gt(bookings.end, input.start)))
    .limit(1);
  if (clash) throw new HttpError(409, "the room is already booked for some of these dates");
  return input;
}
