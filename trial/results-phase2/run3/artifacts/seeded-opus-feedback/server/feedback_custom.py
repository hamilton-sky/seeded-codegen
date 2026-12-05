"""Hand-written rules for Feedback: the hooks the generated router calls and the handlers of its custom actions.

Rules kept here (the spec cannot say them):
- receivedAt is now when left out, and never in the future (400);
- sentiment follows the score: 0-6 detractor, 7-8 passive, 9-10 promoter;
- at most five topics (409 for a sixth);
- closed feedback does not change (409);
- only new feedback may be deleted (409);
- triage needs at least one topic (409);
- every topic's feedbackCount and averageScore (two decimals, null when none) are kept up to date.

hookSets: sentiment, receivedAt. The generated tests assert these fields for presence and type only.
"""

import datetime

from sqlalchemy import text

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.feedback import CreateFeedback, Feedback, UpdateFeedback

MAX_TOPICS = 5


def _now_iso() -> str:
    now = datetime.datetime.now(datetime.UTC)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def _check_not_future(value: str | None) -> None:
    if value is None:
        return
    try:
        moment = datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=datetime.UTC)
    if moment > datetime.datetime.now(datetime.UTC):
        raise HttpError(400, "Received at can't be in the future")


def sentiment_of(score: int) -> str:
    if score <= 6:
        return "detractor"
    if score <= 8:
        return "passive"
    return "promoter"


def _set_sentiment(row_id: str, score: int, ctx: HookContext) -> None:
    ctx.db.execute(
        text("UPDATE feedback SET sentiment = :s WHERE id = :id"),
        {"s": sentiment_of(score), "id": row_id},
    )


def _topic_count(row_id: str, ctx: HookContext) -> int:
    return int(
        ctx.db.execute(
            text("SELECT count(*) FROM feedback_topics WHERE _feedback_id = :id"), {"id": row_id}
        ).scalar_one()
    )


def _check_topic_count(row_id: str, ctx: HookContext) -> None:
    if _topic_count(row_id, ctx) > MAX_TOPICS:
        raise HttpError(409, "Feedback can have at most 5 topics")


def refresh_topic_stats(ctx: HookContext, excluding: str | None = None) -> None:
    """Recounts every topic's feedbackCount and averageScore, leaving out the feedback `excluding` (being deleted)."""
    ctx.db.execute(
        text(
            "UPDATE topics SET "
            "feedback_count = (SELECT count(*) FROM feedback_topics ft JOIN feedback f ON f.id = ft._feedback_id "
            "  WHERE ft._topic_id = topics.id AND (:ex IS NULL OR f.id != :ex)), "
            "average_score = (SELECT round(avg(f.score), 2) FROM feedback_topics ft JOIN feedback f "
            "  ON f.id = ft._feedback_id WHERE ft._topic_id = topics.id AND (:ex IS NULL OR f.id != :ex))"
        ),
        {"ex": excluding},
    )


def before_create(input: CreateFeedback, ctx: HookContext) -> CreateFeedback:
    """receivedAt defaults to now and may not be in the future."""
    if input.received_at is None:
        return input.model_copy(update={"received_at": _now_iso()})
    _check_not_future(input.received_at)
    return input


def after_create(row: Feedback, ctx: HookContext) -> None:
    """Sets the sentiment, checks the topic count and refreshes the topics' numbers."""
    _set_sentiment(row.id, row.score, ctx)
    _check_topic_count(row.id, ctx)
    refresh_topic_stats(ctx)


def before_update(row: Feedback, change: Change[UpdateFeedback], ctx: HookContext) -> None:
    """Closed feedback is kept as it is; a new receivedAt may not be in the future."""
    if row.status == "closed":
        raise HttpError(409, "Closed feedback can't be changed: reopen it first")
    if change.op != "counter":
        _check_not_future(change.input.received_at)


def after_update(row: Feedback, before: Feedback, ctx: HookContext) -> None:
    """Keeps the sentiment in step with the score, checks the topic count and refreshes the topics' numbers."""
    _set_sentiment(row.id, row.score, ctx)
    _check_topic_count(row.id, ctx)
    refresh_topic_stats(ctx)


def before_delete(row: Feedback, ctx: HookContext) -> None:
    """Only new feedback (usually spam) may be deleted."""
    if row.status != "new":
        raise HttpError(409, "Only new feedback can be deleted")
    refresh_topic_stats(ctx, excluding=row.id)


def triage(row: Feedback, before: Feedback, body: object, ctx: HookContext) -> Feedback:
    """new -> triaged: only once the feedback has at least one topic."""
    if _topic_count(row.id, ctx) < 1:
        raise HttpError(409, "Give the feedback at least one topic before triaging it")
    refresh_topic_stats(ctx)
    return row
