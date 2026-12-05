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


def parse_time(text: str) -> datetime:
    """An RFC 3339 time with a zone, as the app stores it (always UTC, ending in Z)."""
    return datetime.fromisoformat(text)


def before_create(input: CreateHandling, ctx: HookContext) -> CreateHandling:
    """
    Runs on POST /handlings after the body validated, before the insert. Return the input to insert, as is or
    changed (input.model_copy(update={...})). Raise HttpError(status, message) to refuse the request: nothing is
    written. ctx.db is the transaction this hook and the insert share.
    """
    sample = ctx.db.execute(
        select(samples.c.collected_at, samples.c.archived_at).where(samples.c.id == input.sample_id)
    ).first()
    if sample is None:
        raise HttpError(400, "Choose a sample that exists")
    if sample.archived_at is not None:
        raise HttpError(409, "An archived sample takes no new log entries")
    handled_at = parse_time(input.handled_at)
    if handled_at > datetime.now(UTC):
        raise HttpError(400, "Handled at can't be in the future")
    if handled_at < parse_time(sample.collected_at):
        raise HttpError(409, "Handled at can't be before the sample was collected")
    return input
