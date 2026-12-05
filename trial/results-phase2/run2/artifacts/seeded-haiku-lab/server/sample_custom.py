"""Hand-written rules for Sample: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
"""

import datetime

from sqlalchemy import func, select

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.sample import CreateSample, Sample, UpdateSample
from server.tables.handling import handlings


def _now_utc() -> str:
    """The current time in the app's stored form: 2031-04-10T09:30:00.000Z."""
    return datetime.datetime.now(datetime.UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def before_create(input: CreateSample, ctx: HookContext) -> CreateSample:
    """A sample cannot be collected in the future."""
    if input.collected_at > _now_utc():
        raise HttpError(400, "Collected at can't be in the future")
    return input


def before_update(row: Sample, change: Change[UpdateSample], ctx: HookContext) -> None:
    """
    An archived or disposed sample is not changed. A new collection time may not be in the future and may not be
    after the sample's earliest log entry.
    """
    if row.archived_at is not None:
        raise HttpError(409, "An archived sample can't be changed: restore it first")
    if row.status == "disposed":
        raise HttpError(409, "A disposed sample can't be changed")
    if change.op == "counter":
        return
    collected = change.input.collected_at
    if collected is None:
        return
    if collected > _now_utc():
        raise HttpError(400, "Collected at can't be in the future")
    earliest = ctx.db.execute(
        select(func.min(handlings.c.handled_at)).where(handlings.c.sample_id == row.id)
    ).scalar()
    if earliest is not None and collected > earliest:
        raise HttpError(409, "Collected at can't be after a log entry for this sample")


def dispose(row: Sample, before: Sample, body: object, ctx: HookContext) -> Sample:
    """Disposing takes the sample out of use; the state change itself is the whole effect."""
    if before.archived_at is not None:
        raise HttpError(409, "An archived sample can't be disposed: restore it first")
    return row
