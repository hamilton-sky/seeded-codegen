"""Hand-written rules for Topic: names are kept in lower case (uniqueness ignores case in the database).

hookSets: name, feedbackCount, averageScore. feedbackCount and averageScore are kept by server/feedback_custom.py.
"""

from server.hooks import Change, HookContext
from server.http import HttpError  # noqa: F401 (a before_* hook raises it to refuse)
from server.models.topic import CreateTopic, Topic, UpdateTopic


def _clean(name: str) -> str:
    return name.strip().lower()


def before_create(input: CreateTopic, ctx: HookContext) -> CreateTopic:
    name = _clean(input.name)
    if len(name) < 2:
        raise HttpError(400, "Name needs at least 2 characters")
    return input.model_copy(update={"name": name})


def before_update(row: Topic, change: Change[UpdateTopic], ctx: HookContext) -> None:
    if change.op == "counter":
        return
    if change.input.name is not None:
        name = _clean(change.input.name)
        if len(name) < 2:
            raise HttpError(400, "Name needs at least 2 characters")
        try:
            change.input.name = name
        except Exception:
            object.__setattr__(change.input, "name", name)
