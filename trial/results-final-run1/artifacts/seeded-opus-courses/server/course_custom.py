"""Hand-written rules for Course: the hooks the generated router calls and the handlers of its custom actions.

When a course gets more seats, people on its waiting list fill them in the order they signed up. Fewer seats take
nobody's seat away.
"""

from server.enrolment_custom import fill_seats
from server.hooks import HookContext
from server.models.course import Course


def after_update(row: Course, before: Course, ctx: HookContext) -> None:
    """Runs on PATCH /courses/:id after the write: more seats go to the waiting list, oldest first."""
    if row.capacity != before.capacity:
        fill_seats(ctx.db, row.id)
