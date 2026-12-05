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


def parse_time(text: str) -> datetime:
    """An RFC 3339 time with a zone, as the app stores it (always UTC, ending in Z)."""
    return datetime.fromisoformat(text)


def before_create(input: CreateSample, ctx: HookContext) -> CreateSample:
    """
    Runs on POST /samples after the body validated, before the insert. Return the input to insert, as is or changed
    (input.model_copy(update={...})). Raise HttpError(status, message) to refuse the request: nothing is written.
    ctx.db is the transaction this hook and the insert share.
    """
    if parse_time(input.collected_at) > datetime.now(UTC):
        raise HttpError(400, "Collected at can't be in the future")
    return input


def before_update(row: Sample, change: Change[UpdateSample], ctx: HookContext) -> None:
    """
    Runs on PATCH /samples/:id after the body validated, before anything is written, with the current row and the
    change (change.op is "replace", "update" or "counter"). Raise HttpError(status, message) to refuse the request:
    nothing is written. ctx.db is the transaction this hook and the write share.
    """
    if row.archived_at is not None:
        raise HttpError(409, "An archived sample can't be changed")
    if row.status == "disposed":
        raise HttpError(409, "A disposed sample can't be changed")
    if isinstance(change, InputChange) and change.input.collected_at is not None:
        new_time = parse_time(change.input.collected_at)
        if new_time > datetime.now(UTC):
            raise HttpError(400, "Collected at can't be in the future")
        times = ctx.db.execute(
            select(handlings.c.handled_at).where(handlings.c.sample_id == row.id)
        ).scalars().all()
        if any(parse_time(t) < new_time for t in times):
            raise HttpError(409, "A log entry is from before the sample was collected")
