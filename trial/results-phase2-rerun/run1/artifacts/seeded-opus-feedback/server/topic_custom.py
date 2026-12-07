"""Hand-written rules for Topic: names are kept in lower case (uniqueness ignores case through the index).

hookSets: name, feedbackCount, averageScore. The generated tests assert these fields for presence and type only.
"""

from server.hooks import Change, HookContext
from server.http import HttpError  # noqa: F401 (a before_* hook raises it to refuse)
from server.models.topic import CreateTopic, Topic, UpdateTopic


def before_create(input: CreateTopic, ctx: HookContext) -> CreateTopic:
    """The name is stored in lower case."""
    return input.model_copy(update={"name": input.name.lower()})


def before_update(row: Topic, change: Change[UpdateTopic], ctx: HookContext) -> None:
    """A new name is stored in lower case."""
    if change.op != "counter" and change.input.name is not None:
        change.input.name = change.input.name.lower()
