"""Hand-written rules for Sample: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
"""

import datetime

import sqlalchemy as sa

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.sample import CreateSample, Sample, UpdateSample
from server.tables.handling import handlings


def _now_text() -> str:
    """The current UTC instant in the stored form, YYYY-MM-DDTHH:MM:SS.sssZ."""
    now = datetime.datetime.now(datetime.UTC)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def before_create(input: CreateSample, ctx: HookContext) -> CreateSample:
    """
    Runs on POST /samples after the body validated, before the insert. Return the input to insert, as is or changed
    (input.model_copy(update={...})). Raise HttpError(status, message) to refuse the request: nothing is written.
    ctx.db is the transaction this hook and the insert share.
    """
    if input.collected_at > _now_text():
        raise HttpError(400, "Collected at can't be in the future")
    return input


def before_update(row: Sample, change: Change[UpdateSample], ctx: HookContext) -> None:
    """
    Runs on PATCH /samples/:id after the body validated, before anything is written, with the current row and the
    change (change.op is "replace", "update" or "counter"). Raise HttpError(status, message) to refuse the request:
    nothing is written. ctx.db is the transaction this hook and the write share.
    """
    if row.archived_at is not None:
        raise HttpError(409, "An archived sample can't be changed: restore it first")
    if row.status == "disposed":
        raise HttpError(409, "A disposed sample can't be changed")

    body = getattr(change, "input", None)
    new_collected = getattr(body, "collected_at", None)
    if new_collected is None:
        return
    if new_collected > _now_text():
        raise HttpError(400, "Collected at can't be in the future")
    earliest = ctx.db.execute(
        sa.select(sa.func.min(handlings.c.handled_at)).where(handlings.c.sample_id == row.id)
    ).scalar()
    if earliest is not None and earliest < new_collected:
        raise HttpError(409, "A log entry is from before the sample was collected")


def dispose(row: Sample, before: Sample, body: object, ctx: HookContext) -> Sample:
    """
    The effect of the transition POST /samples/:id/dispose (received or reported -> disposed): runs after the row
    moved, in the same transaction (ctx.db), with the moved row, the row before and the request body. Do what else
    the move means (other fields, other tables) and return the row to answer with. A raise (e.g. HttpError(409,
    ...)) undoes the move too.
    """
    if before.archived_at is not None:
        raise HttpError(409, "An archived sample can't be disposed: restore it first")
    return row
