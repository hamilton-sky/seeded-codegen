"""Hand-written rules for Feedback: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets: receivedAt, sentiment. The generated tests assert these fields for presence and type only.
"""

from datetime import UTC, datetime

from sqlalchemy import Connection, delete, func, insert, select, update

from server.hooks import Change, HookContext, InputChange
from server.http import HttpError
from server.models.feedback import CreateFeedback, Feedback, UpdateFeedback
from server.tables.feedback import feedback, feedback_topics
from server.tables.topic import topics

MAX_TOPICS = 5


def _now_text() -> str:
    """The current UTC time as the app stores a date-time: YYYY-MM-DDTHH:MM:SS.mmmZ."""
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _refuse_future(received_at: str | None) -> None:
    """A received time may not be after now."""
    if received_at is not None and datetime.fromisoformat(received_at) > datetime.now(UTC):
        raise HttpError(400, "Received at can't be in the future")


def _sentiment_for(score: int) -> str:
    """0 to 6 is a detractor, 7 or 8 passive, 9 or 10 a promoter."""
    if score >= 9:
        return "promoter"
    if score >= 7:
        return "passive"
    return "detractor"


def _topic_count(db: Connection, feedback_id: str) -> int:
    """How many topics a piece of feedback has."""
    return db.execute(
        select(func.count()).select_from(feedback_topics).where(feedback_topics.c["_feedback_id"] == feedback_id)
    ).scalar_one()


def _refresh_topic_stats(db: Connection, exclude_feedback_id: str | None = None) -> None:
    """Recounts every topic's feedback and average score, to two decimals (null when none). Optionally leaves one piece out."""
    for topic_id in db.execute(select(topics.c.id)).scalars().all():
        stats = (
            select(func.count(feedback.c.id), func.avg(feedback.c.score))
            .select_from(feedback_topics.join(feedback, feedback.c.id == feedback_topics.c["_feedback_id"]))
            .where(feedback_topics.c["_topic_id"] == topic_id)
        )
        if exclude_feedback_id is not None:
            stats = stats.where(feedback.c.id != exclude_feedback_id)
        count, average = db.execute(stats).one()
        db.execute(
            update(topics)
            .where(topics.c.id == topic_id)
            .values(feedback_count=count or 0, average_score=None if not count else round(float(average), 2))
        )


def _settle(db: Connection, row: Feedback) -> None:
    """Sets the group from the score, checks the topic cap and refreshes the topics' figures."""
    db.execute(update(feedback).where(feedback.c.id == row.id).values(sentiment=_sentiment_for(row.score)))
    if _topic_count(db, row.id) > MAX_TOPICS:
        raise HttpError(409, "A piece of feedback can have at most 5 topics")
    _refresh_topic_stats(db)


def _reread(db: Connection, feedback_id: str) -> Feedback:
    """The feedback as stored now."""
    result = db.execute(select(feedback).where(feedback.c.id == feedback_id)).one()
    return Feedback.model_validate(result._mapping)


def _require_open(row: Feedback) -> None:
    """Closed feedback is kept as it is."""
    if row.status == "closed":
        raise HttpError(409, "Closed feedback can't be changed")


def _topic_id_from(body: object) -> str:
    """The topic id sent in the body as topicId."""
    value = body.get("topicId") if isinstance(body, dict) else None
    if not isinstance(value, str):
        raise HttpError(400, "Send the topic's id as topicId")
    return value


def _require_topic(db: Connection, topic_id: str) -> None:
    """The topic must exist."""
    if db.execute(select(topics.c.id).where(topics.c.id == topic_id)).first() is None:
        raise HttpError(404, "Topic not found")


def before_create(input: CreateFeedback, ctx: HookContext) -> CreateFeedback:
    """Received now when no time is given; never in the future; no areas means none."""
    if input.received_at is None:
        input = input.model_copy(update={"received_at": _now_text()})
    else:
        _refuse_future(input.received_at)
    return input.model_copy(update={"areas": input.areas or []})


def after_create(row: Feedback, ctx: HookContext) -> None:
    """Sets the group from the score and refreshes the topics' figures."""
    _settle(ctx.db, row)


def before_update(row: Feedback, change: Change[UpdateFeedback], ctx: HookContext) -> None:
    """Closed feedback is locked; a received time may not move into the future."""
    _require_open(row)
    if isinstance(change, InputChange) and "received_at" in change.input.model_fields_set:
        _refuse_future(change.input.received_at)


def after_update(row: Feedback, before: Feedback, ctx: HookContext) -> None:
    """Sets the group from the score and refreshes the topics' figures."""
    _settle(ctx.db, row)


def before_delete(row: Feedback, ctx: HookContext) -> None:
    """Only new feedback (usually spam) may be deleted; the topics' figures leave it out."""
    if row.status != "new":
        raise HttpError(409, "Only new feedback can be deleted")
    _refresh_topic_stats(ctx.db, exclude_feedback_id=row.id)


def add_topic(row: Feedback, body: object, ctx: HookContext) -> Feedback:
    """POST /feedback/:id/add-topic ({"topicId": ...}): adds one topic, at most five per piece of feedback."""
    topic_id = _topic_id_from(body)
    _require_open(row)
    _require_topic(ctx.db, topic_id)
    linked = ctx.db.execute(
        select(feedback_topics).where(
            feedback_topics.c["_feedback_id"] == row.id, feedback_topics.c["_topic_id"] == topic_id
        )
    ).first()
    if linked is None:
        if _topic_count(ctx.db, row.id) >= MAX_TOPICS:
            raise HttpError(409, "A piece of feedback can have at most 5 topics")
        ctx.db.execute(insert(feedback_topics).values({"_feedback_id": row.id, "_topic_id": topic_id}))
        _refresh_topic_stats(ctx.db)
    return _reread(ctx.db, row.id)


def remove_topic(row: Feedback, body: object, ctx: HookContext) -> Feedback:
    """POST /feedback/:id/remove-topic ({"topicId": ...}): takes one topic off."""
    topic_id = _topic_id_from(body)
    _require_open(row)
    _require_topic(ctx.db, topic_id)
    ctx.db.execute(
        delete(feedback_topics).where(
            feedback_topics.c["_feedback_id"] == row.id, feedback_topics.c["_topic_id"] == topic_id
        )
    )
    _refresh_topic_stats(ctx.db)
    return _reread(ctx.db, row.id)


def triage(row: Feedback, before: Feedback, body: object, ctx: HookContext) -> Feedback:
    """The effect of POST /feedback/:id/triage: the feedback needs at least one topic."""
    if _topic_count(ctx.db, row.id) == 0:
        raise HttpError(409, "Add at least one topic before triaging")
    return _reread(ctx.db, row.id)
