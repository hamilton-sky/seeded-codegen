"""Hand-written rules for Topic: names are kept in lower case.

hookSets: name, feedbackCount, averageScore. The counts and averages are kept up to date by the feedback rules, and a
deleted topic leaves the feedback that had it through the database's cascade.
"""

from server.hooks import Change, HookContext
from server.http import HttpError  # noqa: F401 (a before_* hook raises it to refuse)
from server.models.topic import CreateTopic, Topic, UpdateTopic


def before_create(input: CreateTopic, ctx: HookContext) -> CreateTopic:
    return input.model_copy(update={'name': input.name.lower()})


def before_update(row: Topic, change: Change[UpdateTopic], ctx: HookContext) -> None:
    body = getattr(change, 'input', None)
    name = getattr(body, 'name', None)
    if body is not None and name is not None:
        body.name = name.lower()


def before_delete(row: Topic, ctx: HookContext) -> None:
    return None
