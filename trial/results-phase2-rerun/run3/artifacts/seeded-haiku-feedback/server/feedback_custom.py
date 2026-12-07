"""Hand-written rules for Feedback: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets: receivedAt, sentiment, areas. The generated tests assert these fields for presence and type only.
"""

from datetime import UTC, datetime

from sqlalchemy import Connection, select, text
from sqlalchemy import delete as sa_delete
from sqlalchemy import insert as sa_insert
from sqlalchemy import update as sa_update

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.feedback import CreateFeedback, Feedback, UpdateFeedback
from server.tables.feedback import feedback as feedback_table
from server.tables.feedback import feedback_topics
from server.tables.topic import topics

MAX_TOPICS = 5


def _stamp(moment: datetime) -> str:
    """A moment as the app stores a receivedAt: UTC, milliseconds, ending in Z."""
    return moment.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _now_stamp() -> str:
    return _stamp(datetime.now(UTC))


def _check_not_future(value: str) -> None:
    moment = datetime.fromisoformat(value)
    if moment > datetime.now(UTC):
        raise HttpError(400, "Received at can't be in the future")


def _sentiment(score: int) -> str:
    """The Net Promoter groups: 0 to 6 detractor, 7 or 8 passive, 9 or 10 promoter."""
    if score <= 6:
        return "detractor"
    if score <= 8:
        return "passive"
    return "promoter"


def _refresh_topic_counts(conn: Connection, skip: str = "") -> None:
    """Recomputes every topic's feedbackCount and averageScore, leaving out the feedback with id ``skip``."""
    conn.execute(
        text(
            """
            UPDATE topics SET
              feedback_count = (SELECT count(*) FROM feedback_topics ft
                                JOIN feedback f ON f.id = ft._feedback_id
                                WHERE ft._topic_id = topics.id AND f.id <> :skip),
              average_score = (SELECT round(avg(f.score), 2) FROM feedback_topics ft
                               JOIN feedback f ON f.id = ft._feedback_id
                               WHERE ft._topic_id = topics.id AND f.id <> :skip)
            """
        ),
        {"skip": skip},
    )


def _topic_ids(conn: Connection, feedback_id: str) -> list[str]:
    rows = conn.execute(
        select(feedback_topics.c["_topic_id"]).where(feedback_topics.c["_feedback_id"] == feedback_id)
    ).scalars()
    return list(rows)


def _topic_exists(conn: Connection, topic_id: str) -> bool:
    return conn.execute(select(topics.c["id"]).where(topics.c["id"] == topic_id)).first() is not None


def _load(conn: Connection, feedback_id: str) -> Feedback:
    row = conn.execute(select(feedback_table).where(feedback_table.c["id"] == feedback_id)).one()
    return Feedback.model_validate(row._mapping)


def _store_sentiment(conn: Connection, row: Feedback) -> None:
    conn.execute(
        sa_update(feedback_table)
        .where(feedback_table.c["id"] == row.id)
        .values(sentiment=_sentiment(row.score))
    )


def _not_closed(row: Feedback) -> None:
    if row.status == "closed":
        raise HttpError(409, "Closed feedback can't be changed")


def _body_topic_id(body: object) -> str:
    if not isinstance(body, dict) or not isinstance(body.get("topicId"), str):
        raise HttpError(400, "Send the topic's id as topicId")
    topic_id: str = str(body["topicId"])
    return topic_id


def before_create(input: CreateFeedback, ctx: HookContext) -> CreateFeedback:
    """receivedAt defaults to now and may not be in the future."""
    if input.received_at is None:
        received = _now_stamp()
    else:
        _check_not_future(input.received_at)
        received = input.received_at
    return input.model_copy(update={"received_at": received})


def after_create(row: Feedback, ctx: HookContext) -> None:
    """Settles the server-set sentiment and the topics' counts and averages."""
    _store_sentiment(ctx.db, row)
    _refresh_topic_counts(ctx.db)


def before_update(row: Feedback, change: Change[UpdateFeedback], ctx: HookContext) -> None:
    """Closed feedback is kept as it is; receivedAt may not be moved into the future."""
    _not_closed(row)
    if change.op == "counter":
        return
    body = change.input
    if "received_at" in body.model_fields_set and body.received_at is not None:
        _check_not_future(body.received_at)


def after_update(row: Feedback, before: Feedback, ctx: HookContext) -> None:
    """A changed score moves the sentiment and the topics' averages."""
    _store_sentiment(ctx.db, row)
    _refresh_topic_counts(ctx.db)


def before_delete(row: Feedback, ctx: HookContext) -> None:
    """Only new feedback may be deleted (it is usually spam). The topics' counts leave it out."""
    if row.status != "new":
        raise HttpError(409, "Only new feedback can be deleted")
    _refresh_topic_counts(ctx.db, skip=row.id)


def add_topic(row: Feedback, body: object, ctx: HookContext) -> Feedback:
    """POST /feedback/:id/add-topic with {"topicId": ...}: links one topic, at most five per feedback."""
    _not_closed(row)
    topic_id = _body_topic_id(body)
    if not _topic_exists(ctx.db, topic_id):
        raise HttpError(404, "Topic not found")
    linked = _topic_ids(ctx.db, row.id)
    if topic_id not in linked:
        if len(linked) >= MAX_TOPICS:
            raise HttpError(409, f"Feedback can have at most {MAX_TOPICS} topics")
        ctx.db.execute(sa_insert(feedback_topics).values({"_feedback_id": row.id, "_topic_id": topic_id}))
        _refresh_topic_counts(ctx.db)
    return _load(ctx.db, row.id)


def remove_topic(row: Feedback, body: object, ctx: HookContext) -> Feedback:
    """POST /feedback/:id/remove-topic with {"topicId": ...}: unlinks one topic."""
    _not_closed(row)
    topic_id = _body_topic_id(body)
    if not _topic_exists(ctx.db, topic_id):
        raise HttpError(404, "Topic not found")
    if topic_id in _topic_ids(ctx.db, row.id):
        ctx.db.execute(
            sa_delete(feedback_topics).where(
                (feedback_topics.c["_feedback_id"] == row.id) & (feedback_topics.c["_topic_id"] == topic_id)
            )
        )
        _refresh_topic_counts(ctx.db)
    return _load(ctx.db, row.id)


def triage(row: Feedback, before: Feedback, body: object, ctx: HookContext) -> Feedback:
    """new -> triaged: needs at least one topic. A raise undoes the move."""
    if not _topic_ids(ctx.db, row.id):
        raise HttpError(409, "Add at least one topic before triaging")
    return row
