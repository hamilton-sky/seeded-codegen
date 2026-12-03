'''Hand-written rules for Course: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {'error': message}; any other error answers 500. Either way
every write of the request is undone.
'''

from server.enrolment_custom import promote_waitlist
from server.hooks import HookContext
from server.models.course import Course


def after_update(row: Course, before: Course, ctx: HookContext) -> None:
    '''After a capacity change, the waiting list fills any seats that are now free. Fewer seats never remove anyone.'''
    promote_waitlist(ctx.db, row.id)
