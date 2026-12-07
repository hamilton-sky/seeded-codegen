"""Hand-written rules for Handling: the hooks the generated router calls.

- handledAt may not be in the future (400).
- The sample must exist (400).
- An archived sample takes no new log entries (409).
- handledAt may not be before the sample was collected (409).
"""

import datetime

import sqlalchemy as sa

from server.hooks import HookContext
from server.http import HttpError
from server.models.handling import CreateHandling
from server.tables.sample import samples


def _now_iso() -> str:
    """Now, in UTC, written as the app stores date-times (2026-11-30T14:05:00.000Z)."""
    now = datetime.datetime.now(datetime.UTC)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def before_create(input: CreateHandling, ctx: HookContext) -> CreateHandling:
    """Checks the time and the sample before a log entry is written."""
    if input.handled_at > _now_iso():
        raise HttpError(400, "Handled at can't be in the future")
    sample = ctx.db.execute(
        sa.select(samples.c.collected_at, samples.c.archived_at).where(samples.c.id == input.sample_id)
    ).first()
    if sample is None:
        raise HttpError(400, "Choose a sample that exists")
    if sample.archived_at is not None:
        raise HttpError(409, "This sample is archived: restore it before logging anything on it")
    if input.handled_at < sample.collected_at:
        raise HttpError(409, "Handled at can't be before the sample was collected")
    return input
