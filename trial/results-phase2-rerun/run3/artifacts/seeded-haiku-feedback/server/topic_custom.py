"""Hand-written rules for Topic: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets: name. The generated tests assert these fields for presence and type only.
"""

from server.hooks import Change, HookContext
from server.models.topic import CreateTopic, Topic, UpdateTopic


def before_create(input: CreateTopic, ctx: HookContext) -> CreateTopic:
    """Topic names are kept in lower case."""
    return input.model_copy(update={"name": input.name.lower()})


def before_update(row: Topic, change: Change[UpdateTopic], ctx: HookContext) -> None:
    """Topic names are kept in lower case."""
    if change.op == "counter":
        return
    if change.input.name is not None:
        change.input.name = change.input.name.lower()
