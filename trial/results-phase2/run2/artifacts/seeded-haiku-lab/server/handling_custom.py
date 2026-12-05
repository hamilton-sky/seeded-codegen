"""Hand-written rules for Handling: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
"""

import datetime

from sqlalchemy import select

from server.hooks import HookContext
from server.http import HttpError
from server.models.handling import CreateHandling
from server.tables.sample import samples


def _now_utc() -> str:
    """The current time in the app's stored form: 2031-04-10T09:30:00.000Z."""
    return datetime.datetime.now(datetime.UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def before_create(input: CreateHandling, ctx: HookContext) -> CreateHandling:
    """
    A log entry: its sample must exist, be unarchived and not disposed, its time may not be in the future and may
    not be before the sample was collected. Refusals write nothing.
    """
    sample = ctx.db.execute(select(samples).where(samples.c.id == input.sample_id)).first()
    if sample is None:
        raise HttpError(400, "Choose a sample that exists")
    if sample.archived_at is not None:
        raise HttpError(409, "An archived sample takes no new log entries")
    if sample.status == "disposed":
        raise HttpError(409, "A disposed sample takes no new log entries")
    if input.handled_at > _now_utc():
        raise HttpError(400, "Handled at can't be in the future")
    if input.handled_at < sample.collected_at:
        raise HttpError(409, "Handled at can't be before the sample was collected")
    return input
