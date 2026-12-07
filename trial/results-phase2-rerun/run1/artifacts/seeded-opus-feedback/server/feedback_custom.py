"""Hand-written rules for Feedback: the hooks the generated router calls and the handlers of its custom actions.

Rules kept here:
- receivedAt defaults to now and may not be in the future (400);
- sentiment is worked out from the score (0-6 detractor, 7-8 passive, 9-10 promoter);
- a piece of feedback has at most 5 topics (409 on a sixth);
- closed feedback never changes, its topics included (409);
- only new feedback may be deleted (409);
- triage needs at least one topic (409);
- every topic's feedbackCount and averageScore (2 decimals, null when none) follow every change.

hookSets: receivedAt, sentiment, areas. The generated tests assert these fields for presence and type only.
"""

import datetime

import sqlalchemy as sa

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.feedback import CreateFeedback, Feedback, UpdateFeedback
from server.tables.feedback import feedback, feedback_topics
from server.tables.topic import topics

MAX_TOPICS = 5


def _now() -> datetime.datetime:
    return datetime.datetime.now(datetime.UTC)


def _iso(moment: datetime.datetime) -> str:
    moment = moment.astimezone(datetime.UTC)
    return moment.strftime("%Y-%m-%dT%H:%M:%S") + f".{moment.microsecond // 1000:03d}Z"


def _check_not_future(value: str | None) -> None:
    if value is None:
        return
    moment = datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=datetime.UTC)
    if moment > _now():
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
            sa.select(sa.func.count()).select_from(feedback_topics).where(feedback_topics.c._feedback_id == feedback_id)
        ).scalar_one()
    )


def refresh_topic_stats(ctx: HookContext) -> None:
    """Every topic's feedbackCount and averageScore (rounded to 2 decimals, null when no feedback has it)."""
    count = (
        sa.select(sa.func.count())
        .select_from(feedback_topics)
        .where(feedback_topics.c._topic_id == topics.c.id)
        .scalar_subquery()
    )
    average = (
        sa.select(sa.func.round(sa.func.avg(feedback.c.score), 2))
        .select_from(feedback_topics.join(feedback, feedback.c.id == feedback_topics.c._feedback_id))
        .where(feedback_topics.c._topic_id == topics.c.id)
        .scalar_subquery()
    )
    ctx.db.execute(sa.update(topics).values(feedback_count=count, average_score=average))


def _settle(row_id: str, ctx: HookContext) -> None:
    """After a write: the topic limit, the sentiment and the topics' figures."""
    if _topic_count(ctx, row_id) > MAX_TOPICS:
        raise HttpError(409, f"Feedback can have at most {MAX_TOPICS} topics")
    score = ctx.db.execute(sa.select(feedback.c.score).where(feedback.c.id == row_id)).scalar_one()
    ctx.db.execute(sa.update(feedback).where(feedback.c.id == row_id).values(sentiment=sentiment_of(int(score))))
    refresh_topic_stats(ctx)


def _load(row_id: str, ctx: HookContext) -> Feedback:
    result = ctx.db.execute(sa.select(feedback).where(feedback.c.id == row_id)).one()
    return Feedback.model_validate(result._mapping)


def before_create(input: CreateFeedback, ctx: HookContext) -> CreateFeedback:
    """receivedAt is now when not given, and never in the future."""
    if input.received_at is None:
        return input.model_copy(update={"received_at": _iso(_now())})
    _check_not_future(input.received_at)
    return input


def after_create(row: Feedback, ctx: HookContext) -> None:
    """Sentiment from the score, at most 5 topics, topic figures refreshed."""
    _settle(row.id, ctx)


def before_update(row: Feedback, change: Change[UpdateFeedback], ctx: HookContext) -> None:
    """Closed feedback is kept as it is; receivedAt may not move into the future."""
    if row.status == "closed":
        raise HttpError(409, "Closed feedback can't be changed: reopen it first")
    if change.op != "counter":
        _check_not_future(change.input.received_at)


def after_update(row: Feedback, before: Feedback, ctx: HookContext) -> None:
    """Sentiment from the new score, at most 5 topics, topic figures refreshed."""
    _settle(row.id, ctx)


def before_delete(row: Feedback, ctx: HookContext) -> None:
    """Only new feedback may be deleted; its topics' figures drop it."""
    if row.status != "new":
        raise HttpError(409, "Only new feedback can be deleted")
    ctx.db.execute(sa.delete(feedback_topics).where(feedback_topics.c._feedback_id == row.id))
    refresh_topic_stats(ctx)


def _topic_id_from(body: object) -> str:
    topic_id = body.get("topicId") if isinstance(body, dict) else None
    if not isinstance(topic_id, str) or not topic_id:
        raise HttpError(400, "Choose a topic")
    return topic_id


def _require_topic(topic_id: str, ctx: HookContext) -> None:
    found = ctx.db.execute(sa.select(topics.c.id).where(topics.c.id == topic_id)).first()
    if found is None:
        raise HttpError(404, "Topic not found")


def _linked(row_id: str, topic_id: str, ctx: HookContext) -> bool:
    return (
        ctx.db.execute(
            sa.select(feedback_topics.c._topic_id).where(
                feedback_topics.c._feedback_id == row_id, feedback_topics.c._topic_id == topic_id
            )
        ).first()
        is not None
    )


def add_topic(row: Feedback, body: object, ctx: HookContext) -> Feedback:
    """POST /feedback/:id/add-topic {"topicId": ...}: adds one topic (once), at most 5, never on closed feedback."""
    topic_id = _topic_id_from(body)
    _require_topic(topic_id, ctx)
    if row.status == "closed":
        raise HttpError(409, "Closed feedback can't be changed: reopen it first")
    if not _linked(row.id, topic_id, ctx):
        if _topic_count(ctx, row.id) >= MAX_TOPICS:
            raise HttpError(409, f"Feedback can have at most {MAX_TOPICS} topics")
        ctx.db.execute(sa.insert(feedback_topics).values(_feedback_id=row.id, _topic_id=topic_id))
        refresh_topic_stats(ctx)
    return _load(row.id, ctx)


def remove_topic(row: Feedback, body: object, ctx: HookContext) -> Feedback:
    """POST /feedback/:id/remove-topic {"topicId": ...}: takes one topic off, never on closed feedback."""
    topic_id = _topic_id_from(body)
    _require_topic(topic_id, ctx)
    if row.status == "closed":
        raise HttpError(409, "Closed feedback can't be changed: reopen it first")
    ctx.db.execute(
        sa.delete(feedback_topics).where(
            feedback_topics.c._feedback_id == row.id, feedback_topics.c._topic_id == topic_id
        )
    )
    refresh_topic_stats(ctx)
    return _load(row.id, ctx)


def triage(row: Feedback, before: Feedback, body: object, ctx: HookContext) -> Feedback:
    """new -> triaged: only once the feedback has at least one topic."""
    if _topic_count(ctx, row.id) < 1:
        raise HttpError(409, "Give the feedback at least one topic before triaging it")
    return row
