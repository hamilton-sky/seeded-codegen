"""Hand-written rules for Feedback: the hooks the generated router calls and the handlers of its custom actions.

hookSets: sentiment, receivedAt.

Rules kept here:
- receivedAt defaults to now and may never be in the future (400).
- sentiment is worked out from score: 0-6 detractor, 7-8 passive, 9-10 promoter.
- a piece of feedback has at most five topics (409 for a sixth).
- closed feedback is kept as it is: any change is a 409.
- only new feedback can be deleted (409).
- triage needs at least one topic (409).
- every topic's feedbackCount and averageScore (2 decimals, null when none) are kept up to date.
"""

import datetime

from sqlalchemy import text

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.feedback import CreateFeedback, Feedback, UpdateFeedback

MAX_TOPICS = 5


def _now_iso() -> str:
    now = datetime.datetime.now(datetime.UTC)
    return now.strftime("%Y-%m-%dT%H:%M:%S") + f".{now.microsecond // 1000:03d}Z"


def _check_not_future(value: str | None) -> None:
    if value is None:
        return
    try:
        when = datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return
    if when.tzinfo is None:
        when = when.replace(tzinfo=datetime.UTC)
    if when > datetime.datetime.now(datetime.UTC):
        raise HttpError(400, "Received at can't be in the future")


def sentiment_of(score: int) -> str:
    if score <= 6:
        return "detractor"
    if score <= 8:
        return "passive"
    return "promoter"


def _topic_count(ctx: HookContext, feedback_id: str) -> int:
    return int(
        ctx.db.execute(
            text("SELECT count(*) FROM feedback_topics WHERE _feedback_id = :id"), {"id": feedback_id}
        ).scalar_one()
    )


def refresh_topic_stats(ctx: HookContext, exclude_feedback_id: str = "") -> None:
    """Recomputes every topic's feedbackCount and averageScore, leaving out one feedback about to be deleted."""
    ctx.db.execute(
        text(
            "UPDATE topics SET "
            "feedback_count = (SELECT count(*) FROM feedback_topics ft "
            "  WHERE ft._topic_id = topics.id AND ft._feedback_id != :ex), "
            "average_score = (SELECT round(avg(f.score), 2) FROM feedback_topics ft "
            "  JOIN feedback f ON f.id = ft._feedback_id "
            "  WHERE ft._topic_id = topics.id AND f.id != :ex)"
        ),
        {"ex": exclude_feedback_id},
    )


def _settle(row: Feedback, ctx: HookContext) -> None:
    if _topic_count(ctx, row.id) > MAX_TOPICS:
        raise HttpError(409, "Feedback can have at most 5 topics")
    ctx.db.execute(
        text("UPDATE feedback SET sentiment = :s WHERE id = :id"),
        {"s": sentiment_of(row.score), "id": row.id},
    )
    refresh_topic_stats(ctx)


def before_create(input: CreateFeedback, ctx: HookContext) -> CreateFeedback:
    if input.received_at is None:
        return input.model_copy(update={"received_at": _now_iso()})
    _check_not_future(input.received_at)
    return input


def after_create(row: Feedback, ctx: HookContext) -> None:
    _settle(row, ctx)


def before_update(row: Feedback, change: Change[UpdateFeedback], ctx: HookContext) -> None:
    if row.status == "closed":
        raise HttpError(409, "Closed feedback can't be changed: reopen it first")
    if change.op != "counter":
        fields = change.input.model_fields_set
        if "received_at" in fields:
            _check_not_future(change.input.received_at)


def after_update(row: Feedback, before: Feedback, ctx: HookContext) -> None:
    _settle(row, ctx)


def before_delete(row: Feedback, ctx: HookContext) -> None:
    if row.status != "new":
        raise HttpError(409, "Only new feedback can be deleted")
    refresh_topic_stats(ctx, exclude_feedback_id=row.id)


def triage(row: Feedback, before: Feedback, body: object, ctx: HookContext) -> Feedback:
    if _topic_count(ctx, row.id) < 1:
        raise HttpError(409, "Give the feedback at least one topic before triaging it")
    return row
