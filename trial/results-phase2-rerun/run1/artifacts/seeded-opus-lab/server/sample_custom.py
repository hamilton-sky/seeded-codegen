"""Hand-written rules for Sample: the hooks the generated router calls.

- collectedAt may not be in the future (400).
- An archived or disposed sample changes no more (409).
- collectedAt may not move after the sample's earliest log entry (409).
"""

import datetime

import sqlalchemy as sa

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.sample import CreateSample, Sample, UpdateSample
from server.tables.handling import handlings


def _now_iso() -> str:
    """Now, in UTC, written as the app stores date-times (2026-11-30T14:05:00.000Z)."""
    now = datetime.datetime.now(datetime.UTC)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def _check_not_future(value: str | None) -> None:
    if value is not None and value > _now_iso():
        raise HttpError(400, "Collected at can't be in the future")


def before_create(input: CreateSample, ctx: HookContext) -> CreateSample:
    """Refuses a collection time in the future."""
    _check_not_future(input.collected_at)
    return input


def before_update(row: Sample, change: Change[UpdateSample], ctx: HookContext) -> None:
    """Refuses any change to an archived or disposed sample, and a collection time in the future or after its log."""
    if row.archived_at is not None:
        raise HttpError(409, "This sample is archived: restore it before changing it")
    if row.status == "disposed":
        raise HttpError(409, "This sample has been disposed of and can't be changed")
    if change.op == "counter":
        return
    collected_at = change.input.collected_at
    if collected_at is None:
        return
    _check_not_future(collected_at)
    earliest = ctx.db.execute(
        sa.select(sa.func.min(handlings.c.handled_at)).where(handlings.c.sample_id == row.id)
    ).scalar()
    if earliest is not None and collected_at > earliest:
        raise HttpError(409, "Collected at can't be after the sample's first log entry")
