"""Hand-written rules for Handling: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
"""

from datetime import UTC, datetime

from sqlalchemy import select

from server.hooks import HookContext
from server.http import HttpError
from server.models.handling import CreateHandling
from server.tables.sample import samples


def _now_utc() -> str:
    """The current time in the app's stored form: UTC to the millisecond, ending in Z (sorts as text)."""
    now = datetime.now(UTC)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def before_create(input: CreateHandling, ctx: HookContext) -> CreateHandling:
    """
    Runs on POST /handlings after the body validated, before the insert. A log entry must be for a sample that
    exists, is not archived, and is not dated before the sample was collected or in the future. Raise
    HttpError(status, message) to refuse the request: nothing is written.
    """
    if input.handled_at > _now_utc():
        raise HttpError(400, "Handled at can't be in the future")
    sample = ctx.db.execute(
        select(samples.c.collected_at, samples.c.archived_at).where(samples.c.id == input.sample_id)
    ).first()
    if sample is None:
        raise HttpError(400, "Choose a sample that exists")
    collected_at, archived_at = sample
    if archived_at is not None:
        raise HttpError(409, "This sample is archived: restore it before logging a handling")
    if input.handled_at < collected_at:
        raise HttpError(409, "A handling cannot be before the sample was collected")
    return input
