// Hand-written rules for Booking: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { and, eq, gt, lt } from "drizzle-orm";
import { bookings } from "../db/booking-schema.ts";
import type { Booking } from "../db/booking-schema.ts";
import { rooms } from "../db/room-schema.ts";
import type { CreateBooking } from "../shared/booking.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on POST /bookings after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateBooking, ctx: HookContext): Promise<CreateBooking> {
  const [room] = await ctx.db
    .select({ id: rooms.id })
    .from(rooms)
    .where(eq(rooms.id, input.roomId))
    .limit(1);
  if (!room) throw new HttpError(400, "roomId must name an existing room");

  // Dates are YYYY-MM-DD (checked by the schema), so string order is date order.
  if (input.end <= input.start) throw new HttpError(400, "end must be after start");

  // Two bookings overlap when one starts before the other ends. Only active bookings block a room.
  const [clash] = await ctx.db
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
  if (clash) throw new HttpError(409, "room is already booked for those dates");

  // Every new booking is active; a status sent on create is ignored.
  return { ...input, status: "active" };
}

/**
 * POST /bookings/:id/cancel ("Cancel"): runs with the row (404 before this when there is none),
 * the request body and the context (ctx.db is the transaction the action runs in; a throw undoes its writes);
 * the response is the row it returns.
 */
export async function cancel(row: Booking, _body: unknown, ctx: HookContext): Promise<Booking> {
  if (row.status === "cancelled") throw new HttpError(409, "booking is already cancelled");
  const [updated] = await ctx.db
    .update(bookings)
    .set({ status: "cancelled" })
    .where(eq(bookings.id, row.id))
    .returning();
  if (!updated) throw new HttpError(404, "booking not found");
  return updated;
}
