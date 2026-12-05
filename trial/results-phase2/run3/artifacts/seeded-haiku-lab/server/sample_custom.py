"""Hand-written rules for Sample: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
"""

from datetime import UTC, datetime

from sqlalchemy import select

from server.hooks import Change, HookContext, InputChange
from server.http import HttpError
from server.models.sample import CreateSample, Sample, UpdateSample
from server.tables.handling import handlings


def _now_utc() -> str:
    """The current time in the app's stored form: UTC to the millisecond, ending in Z (sorts as text)."""
    now = datetime.now(UTC)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def before_create(input: CreateSample, ctx: HookContext) -> CreateSample:
    """
    Runs on POST /samples after the body validated, before the insert. A sample cannot be collected in the future.
    Raise HttpError(status, message) to refuse the request: nothing is written.
    """
    if input.collected_at > _now_utc():
        raise HttpError(400, "Collected at can't be in the future")
    return input


def before_update(row: Sample, change: Change[UpdateSample], ctx: HookContext) -> None:
    """
    Runs on PATCH /samples/:id before anything is written. An archived sample takes no change. A new collection time
    may not be in the future, nor later than a handling already logged for the sample.
    """
    if row.archived_at is not None:
        raise HttpError(409, "This sample is archived: restore it before changing it")
    if isinstance(change, InputChange) and change.input.collected_at is not None:
        collected = change.input.collected_at
        if collected > _now_utc():
            raise HttpError(400, "Collected at can't be in the future")
        earlier = ctx.db.execute(
            select(handlings.c.id)
            .where(handlings.c.sample_id == row.id, handlings.c.handled_at < collected)
            .limit(1)
        ).first()
        if earlier is not None:
            raise HttpError(409, "A handling is dated before this collection time")
