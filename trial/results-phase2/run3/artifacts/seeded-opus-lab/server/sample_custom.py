"""Hand-written rules for Sample: the hooks the generated router calls.

- collectedAt may not be in the future (create and edit): 400.
- an archived sample takes no change: 409.
- collectedAt may not move after the sample's earliest log entry: 409.
"""

import datetime

import sqlalchemy as sa

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.sample import CreateSample, Sample, UpdateSample
from server.tables.handling import handlings


def _parse(value: str) -> datetime.datetime:
    """An RFC 3339 time with a zone, as an aware datetime."""
    text = value.strip()
    if text.endswith(("Z", "z")):
        text = text[:-1] + "+00:00"
    parsed = datetime.datetime.fromisoformat(text)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=datetime.UTC)
    return parsed


def _not_in_future(value: str | None) -> None:
    if value is None:
        return
    if _parse(value) > datetime.datetime.now(datetime.UTC):
        raise HttpError(400, "Collected at can't be in the future")


def before_create(input: CreateSample, ctx: HookContext) -> CreateSample:
    """Refuses a collection time in the future."""
    _not_in_future(input.collected_at)
    return input


def before_update(row: Sample, change: Change[UpdateSample], ctx: HookContext) -> None:
    """Refuses any change to an archived sample, and a collection time in the future or after its log."""
    if row.archived_at is not None:
        raise HttpError(409, "This sample is archived: restore it before changing it")
    if change.op == "counter":
        return
    collected_at = change.input.collected_at
    if collected_at is None:
        return
    _not_in_future(collected_at)
    earliest = ctx.db.execute(
        sa.select(sa.func.min(handlings.c.handled_at)).where(handlings.c.sample_id == row.id)
    ).scalar()
    if earliest is not None and _parse(collected_at) > _parse(str(earliest)):
        raise HttpError(409, "Collected at can't be after the sample's first log entry")
