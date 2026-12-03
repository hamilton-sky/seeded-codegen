"""Hand-written rules for Course: the hooks the generated router calls and the handlers of its custom actions.

More seats go to the waiting list in sign-up order; fewer seats take nobody's seat away (nobody new gets one until
enough people have dropped).
"""

from server.enrolment_custom import fill_seats
from server.hooks import HookContext
from server.models.course import Course


def after_update(row: Course, before: Course, ctx: HookContext) -> None:
    """Fills any free seats from the waiting list, longest waiting first."""
    fill_seats(ctx.db, row.id)
