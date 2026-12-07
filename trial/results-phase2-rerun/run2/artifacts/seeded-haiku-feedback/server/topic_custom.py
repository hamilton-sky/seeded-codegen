# Hand-written rules for Topic: names are kept in lower case.
# hookSets: name.

from server.hooks import Change, HookContext
from server.http import HttpError  # noqa: F401 (a before_* hook raises it to refuse)
from server.models.topic import CreateTopic, Topic, UpdateTopic


def before_create(input: CreateTopic, ctx: HookContext) -> CreateTopic:
    return input.model_copy(update={"name": input.name.lower()})


def before_update(row: Topic, change: Change[UpdateTopic], ctx: HookContext) -> None:
    if change.op != "counter" and change.input.name is not None:
        change.input.name = change.input.name.lower()
