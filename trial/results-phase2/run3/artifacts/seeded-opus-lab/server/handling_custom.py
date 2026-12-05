"""Hand-written rules for Handling: the hooks the generated router calls.

- the sample must exist: 400.
- an archived sample takes no new log entries: 409.
- handledAt may not be in the future: 400.
- handledAt may not be before the sample was collected: 409.
"""

import datetime

import sqlalchemy as sa

from server.hooks import HookContext
from server.http import HttpError
from server.models.handling import CreateHandling
from server.tables.sample import samples


def _parse(value: str) -> datetime.datetime:
    """An RFC 3339 time with a zone, as an aware datetime."""
    text = value.strip()
    if text.endswith(("Z", "z")):
        text = text[:-1] + "+00:00"
    parsed = datetime.datetime.fromisoformat(text)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=datetime.UTC)
    return parsed


def before_create(input: CreateHandling, ctx: HookContext) -> CreateHandling:
    """Checks the sample and the time of the entry before it is written."""
    sample = ctx.db.execute(
        sa.select(samples.c.collected_at, samples.c.archived_at).where(samples.c.id == input.sample_id)
    ).first()
    if sample is None:
        raise HttpError(400, "Choose a sample that exists")
    if _parse(input.handled_at) > datetime.datetime.now(datetime.UTC):
        raise HttpError(400, "Handled at can't be in the future")
    if sample.archived_at is not None:
        raise HttpError(409, "This sample is archived: restore it before logging on it")
    if _parse(input.handled_at) < _parse(str(sample.collected_at)):
        raise HttpError(409, "Handled at can't be before the sample was collected")
    return input
