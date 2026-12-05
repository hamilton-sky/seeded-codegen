"""Hand-written rules for Topic: names are kept in lower case.

hookSets: name, feedbackCount, averageScore. feedbackCount and averageScore are kept by server/feedback_custom.py.
"""

from server.hooks import Change, HookContext
from server.http import HttpError  # noqa: F401 (a before_* hook raises it to refuse)
from server.models.topic import CreateTopic, Topic, UpdateTopic


def before_create(input: CreateTopic, ctx: HookContext) -> CreateTopic:
    """Stores the name in lower case."""
    return input.model_copy(update={"name": input.name.lower()})


def before_update(row: Topic, change: Change[UpdateTopic], ctx: HookContext) -> None:
    """A new name is stored in lower case too."""
    if change.op == "counter":
        return
    name = getattr(change.input, "name", None)
    if isinstance(name, str):
        try:
            change.input.name = name.lower()
        except Exception:
            object.__setattr__(change.input, "name", name.lower())
