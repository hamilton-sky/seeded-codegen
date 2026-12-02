"""Hand-written rules for Booking: the hooks the generated router calls and the handlers of its custom actions.

The booking target's rules (targets/booking/requests.md) that cross fields or rows, which the spec cannot express:
the end after the start, a status only the server sets, no overlap with an active booking of the same room, and
cancelling. That each date is written YYYY-MM-DD is the spec's (format "date"): the body is checked before any hook.
The Python counterpart of targets/booking/custom/src/server/booking.custom.ts.
"""

import sqlalchemy as sa

from server.hooks import HookContext
from server.http import HttpError
from server.models.booking import Booking, CreateBooking
from server.tables.booking import bookings


def before_create(input: CreateBooking, ctx: HookContext) -> CreateBooking:
    """
    Runs on POST /bookings after the body validated (so both dates are YYYY-MM-DD), before the insert. Refuses an end
    that is not after the start (400), and a booking overlapping an active booking of the same room (409). A client
    ``status`` is ignored: every new booking is active. Dates in YYYY-MM-DD order as strings, so they are compared as
    strings: two bookings overlap when each starts before the other ends.
    """
    if input.end <= input.start:
        raise HttpError(400, "end must be after start")
    clash = ctx.db.execute(
        sa.select(bookings.c.id)
        .where(
            bookings.c.room_id == input.room_id,
            bookings.c.status == "active",
            bookings.c.start < input.end,
            bookings.c.end > input.start,
        )
        .limit(1)
    ).first()
    if clash is not None:
        raise HttpError(409, "the room is already booked for some of these dates")
    return input.model_copy(update={"status": "active"})


def cancel(row: Booking, body: object, ctx: HookContext) -> Booking:
    """POST /bookings/:id/cancel: marks an active booking cancelled and answers the stored row; a cancelled one is 409."""
    _ = body
    if row.status == "cancelled":
        raise HttpError(409, "the booking is already cancelled")
    updated = ctx.db.execute(
        sa.update(bookings)
        .where(bookings.c.id == row.id, bookings.c.status == "active")
        .values(status="cancelled")
        .returning(*bookings.c)
    ).first()
    if updated is None:
        raise HttpError(409, "the booking is already cancelled")
    return Booking.model_validate(updated._mapping)
