// Hand-written rules for Booking: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { and, eq, gt, lt } from "drizzle-orm";
import type { CreateBooking } from "../shared/booking.ts";
import { bookings, type Booking } from "../db/booking-schema.ts";
import { rooms } from "../db/room-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on POST /bookings after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateBooking, ctx: HookContext): Promise<CreateBooking> {
  // Dates are validated YYYY-MM-DD, so string order is date order.
  if (input.end <= input.start) {
    throw new HttpError(400, "end must be after start");
  }

  const room = await ctx.db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, input.roomId)).limit(1);
  if (room.length === 0) {
    throw new HttpError(400, "roomId does not refer to an existing room");
  }

  // Two bookings overlap when each starts before the other ends.
  const clash = await ctx.db
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        eq(bookings.roomId, input.roomId),
        eq(bookings.status, "active"),
        lt(bookings.start, input.end),
        gt(bookings.end, input.start),
      ),
    )
    .limit(1);
  if (clash.length > 0) {
    throw new HttpError(409, "the room is already booked for an overlapping time");
  }

  // Every new booking is active; a sent status is ignored.
  return { ...input, status: "active" };
}

/**
 * POST /bookings/:id/cancel, for when the spec declares the action `cancel`: marks an active booking cancelled,
 * 409 when it already is.
 */
export async function cancel(row: Booking, _body: unknown, ctx: HookContext): Promise<Booking> {
  if (row.status === "cancelled") {
    throw new HttpError(409, "booking is already cancelled");
  }
  const [updated] = await ctx.db
    .update(bookings)
    .set({ status: "cancelled" })
    .where(eq(bookings.id, row.id))
    .returning();
  if (!updated) throw new HttpError(404, "booking not found");
  return updated;
}
