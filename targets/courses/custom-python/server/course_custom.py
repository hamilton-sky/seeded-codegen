"""Hand-written rules for Course: a course given more seats fills them from its waiting list.

Lowering the capacity never removes anyone already enrolled; it only means nobody new gets a seat until enough have
dropped.
"""

from server.enrolment_custom import promote
from server.hooks import HookContext
from server.models.course import Course


def after_update(row: Course, before: Course, ctx: HookContext) -> None:
    """Runs on PATCH /courses/:id after the write: more seats than before go to the waiting list, oldest first."""
    if row.capacity > before.capacity:
        promote(row.id, ctx)
