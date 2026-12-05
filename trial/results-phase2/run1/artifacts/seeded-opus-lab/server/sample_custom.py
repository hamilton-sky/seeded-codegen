"""Hand-written rules for Sample: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
"""

from server.hooks import Change, HookContext
from server.http import HttpError  # noqa: F401 (a before_* hook raises it to refuse)
from server.models.sample import CreateSample, Sample, UpdateSample


def before_create(input: CreateSample, ctx: HookContext) -> CreateSample:
    """
    Runs on POST /samples after the body validated, before the insert. Return the input to insert, as is or changed
    (input.model_copy(update={...})). Raise HttpError(status, message) to refuse the request: nothing is written.
    ctx.db is the transaction this hook and the insert share.
    """
    return input


def before_update(row: Sample, change: Change[UpdateSample], ctx: HookContext) -> None:
    """
    Runs on PATCH /samples/:id after the body validated, before anything is written, with the current row and the
    change (change.op is "replace", "update" or "counter"). Raise HttpError(status, message) to refuse the request:
    nothing is written. ctx.db is the transaction this hook and the write share.
    """
