# Hand-written rules for Feedback: the hooks the router calls and the handlers of its custom actions.
# hookSets: receivedAt, sentiment.

import datetime

from sqlalchemy import delete, func, insert, select, update

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.feedback import CreateFeedback, Feedback, UpdateFeedback
from server.tables.feedback import feedback, feedback_topics
from server.tables.topic import topics

MAX_TOPICS = 5


def _now_received() -> str:
    now = datetime.datetime.now(datetime.UTC)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def _check_not_future(value: str | None) -> None:
    if value is None:
        return
    when = datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
    if when > datetime.datetime.now(datetime.UTC):
        raise HttpError(400, "Received at can't be in the future")


def _sentiment(score: int) -> str:
    if score <= 6:
        return "detractor"
    if score <= 8:
        return "passive"
    return "promoter"


def _check_open(row: Feedback) -> None:
    if row.status == "closed":
        raise HttpError(409, "Closed feedback can't be changed: reopen it first")


def _topic_ids(conn, feedback_id: str) -> list[str]:
    rows = conn.execute(
        select(feedback_topics.c["_topic_id"]).where(feedback_topics.c["_feedback_id"] == feedback_id)
    ).scalars()
    return list(rows)


def _refresh_topics(conn, topic_ids) -> None:
    # Each topic's feedback count and average score (2 decimals, null when none).
    for topic_id in set(topic_ids):
        count, avg = conn.execute(
            select(func.count(feedback.c["id"]), func.avg(feedback.c["score"]))
            .select_from(feedback_topics.join(feedback, feedback_topics.c["_feedback_id"] == feedback.c["id"]))
            .where(feedback_topics.c["_topic_id"] == topic_id)
        ).one()
        conn.execute(
            update(topics)
            .where(topics.c["id"] == topic_id)
            .values(feedback_count=count or 0, average_score=round(float(avg), 2) if count else None)
        )


def _reload(conn, feedback_id: str) -> Feedback:
    row = conn.execute(select(feedback).where(feedback.c["id"] == feedback_id)).one()
    return Feedback.model_validate(row._mapping)


def _topic_id_from(body: object) -> str:
    if not isinstance(body, dict) or not isinstance(body.get("topicId"), str):
        raise HttpError(400, "Send the topic's id as topicId")
    return body["topicId"]


def _require_topic(conn, topic_id: str) -> None:
    if conn.execute(select(topics.c["id"]).where(topics.c["id"] == topic_id)).first() is None:
        raise HttpError(400, "Topic not found")


def before_create(input: CreateFeedback, ctx: HookContext) -> CreateFeedback:
    received = input.received_at if input.received_at is not None else _now_received()
    _check_not_future(received)
    return input.model_copy(update={"received_at": received})


def after_create(row: Feedback, ctx: HookContext) -> None:
    ctx.db.execute(update(feedback).where(feedback.c["id"] == row.id).values(sentiment=_sentiment(row.score)))


def before_update(row: Feedback, change: Change[UpdateFeedback], ctx: HookContext) -> None:
    _check_open(row)
    if change.op != "counter":
        _check_not_future(change.input.received_at)


def after_update(row: Feedback, before: Feedback, ctx: HookContext) -> None:
    if row.score != before.score:
        ctx.db.execute(update(feedback).where(feedback.c["id"] == row.id).values(sentiment=_sentiment(row.score)))
        _refresh_topics(ctx.db, _topic_ids(ctx.db, row.id))


def before_delete(row: Feedback, ctx: HookContext) -> None:
    if row.status != "new":
        raise HttpError(409, "Only new feedback can be deleted")
    topic_ids = _topic_ids(ctx.db, row.id)
    ctx.db.execute(delete(feedback_topics).where(feedback_topics.c["_feedback_id"] == row.id))
    _refresh_topics(ctx.db, topic_ids)


def add_topic(row: Feedback, body: object, ctx: HookContext) -> Feedback:
    topic_id = _topic_id_from(body)
    _check_open(row)
    _require_topic(ctx.db, topic_id)
    current = _topic_ids(ctx.db, row.id)
    if topic_id in current:
        return _reload(ctx.db, row.id)
    if len(current) >= MAX_TOPICS:
        raise HttpError(409, "Feedback can have at most 5 topics")
    ctx.db.execute(insert(feedback_topics).values({"_feedback_id": row.id, "_topic_id": topic_id}))
    _refresh_topics(ctx.db, [topic_id])
    return _reload(ctx.db, row.id)


def remove_topic(row: Feedback, body: object, ctx: HookContext) -> Feedback:
    topic_id = _topic_id_from(body)
    _check_open(row)
    if topic_id in _topic_ids(ctx.db, row.id):
        ctx.db.execute(
            delete(feedback_topics).where(
                feedback_topics.c["_feedback_id"] == row.id, feedback_topics.c["_topic_id"] == topic_id
            )
        )
        _refresh_topics(ctx.db, [topic_id])
    return _reload(ctx.db, row.id)


def triage(row: Feedback, before: Feedback, body: object, ctx: HookContext) -> Feedback:
    if not _topic_ids(ctx.db, row.id):
        raise HttpError(409, "Add at least one topic before triaging")
    return _reload(ctx.db, row.id)
