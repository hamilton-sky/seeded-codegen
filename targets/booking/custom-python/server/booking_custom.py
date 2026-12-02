"""Hand-written rules for Booking: the one rule that crosses rows, which the spec cannot express.

The spec holds the rest: YYYY-MM-DD dates (format "date"), a status only the server sets, and cancelling (a state
machine: active -> cancelled, 409 when already cancelled). The Python counterpart of
targets/booking/custom/src/server/booking.custom.ts.
"""

import sqlalchemy as sa

from server.hooks import HookContext
from server.http import HttpError
from server.models.booking import CreateBooking
from server.tables.booking import bookings


def before_create(input: CreateBooking, ctx: HookContext) -> CreateBooking:
    """
    Runs on POST /bookings after the body validated (so both dates are YYYY-MM-DD), before the insert. Refuses an end
    that is not after the start (400), and a booking overlapping an active booking of the same room (409). Dates in
    YYYY-MM-DD order as strings, so they are compared as strings: two bookings overlap when each starts before the other
    ends.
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
    return input
