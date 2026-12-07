"""Hand-written rules for Feedback: sentiment, the received time, the closed and new-only rules, and the topic links.

hookSets: receivedAt, sentiment. The generated tests assert these fields for presence and type only.
"""

from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import Connection, delete, func, insert, select, update

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.feedback import CreateFeedback, Feedback, UpdateFeedback
from server.tables.feedback import feedback, feedback_topics
from server.tables.topic import topics

MAX_TOPICS = 5
CLOSED_MESSAGE = 'Closed feedback cannot be changed: reopen it first'


def _sentiment(score: int) -> str:
    if score <= 6:
        return 'detractor'
    if score <= 8:
        return 'passive'
    return 'promoter'


def _not_future(text: str) -> None:
    if datetime.fromisoformat(text) > datetime.now(UTC):
        raise HttpError(400, 'Received at cannot be in the future')


def _now_text() -> str:
    return datetime.now(UTC).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def _topic_ids(conn: Connection, feedback_id: str) -> list[str]:
    query = select(feedback_topics.c['_topic_id']).where(feedback_topics.c['_feedback_id'] == feedback_id)
    return list(conn.execute(query).scalars().all())


def _refresh_topics(conn: Connection, topic_ids: list[str]) -> None:
    """Recounts each topic's feedback and stores its count and its average score (two decimals, half up)."""
    for topic_id in set(topic_ids):
        count, total = conn.execute(
            select(func.count(), func.sum(feedback.c.score))
            .select_from(feedback_topics.join(feedback, feedback.c.id == feedback_topics.c['_feedback_id']))
            .where(feedback_topics.c['_topic_id'] == topic_id)
        ).one()
        average = None
        if count:
            average = float((Decimal(int(total)) / Decimal(int(count))).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))
        conn.execute(
            update(topics).where(topics.c.id == topic_id).values(feedback_count=int(count), average_score=average)
        )


def _read(conn: Connection, feedback_id: str) -> Feedback:
    row = conn.execute(select(feedback).where(feedback.c.id == feedback_id)).one()
    return Feedback.model_validate(row._mapping)


def _topic_id_of(body: object) -> str:
    topic_id = body.get('topicId') if isinstance(body, dict) else None
    if not isinstance(topic_id, str):
        raise HttpError(400, 'Send the topic id as topicId')
    return topic_id


def _require_topic(conn: Connection, topic_id: str) -> None:
    if conn.execute(select(topics.c.id).where(topics.c.id == topic_id)).first() is None:
        raise HttpError(400, 'No topic has that topicId')


def before_create(input: CreateFeedback, ctx: HookContext) -> CreateFeedback:
    if input.received_at is not None:
        _not_future(input.received_at)
    return input


def after_create(row: Feedback, ctx: HookContext) -> None:
    changes: dict[str, object] = {'sentiment': _sentiment(row.score)}
    if row.received_at is None:
        changes['received_at'] = _now_text()
    ctx.db.execute(update(feedback).where(feedback.c.id == row.id).values(**changes))


def before_update(row: Feedback, change: Change[UpdateFeedback], ctx: HookContext) -> None:
    if row.status == 'closed':
        raise HttpError(409, CLOSED_MESSAGE)
    body = getattr(change, 'input', None)
    received = getattr(body, 'received_at', None)
    if received is not None:
        _not_future(received)
    score = getattr(body, 'score', None)
    if score is None:
        score = row.score
    # Written before the change, so the change's own write (which does not touch sentiment) keeps it.
    ctx.db.execute(update(feedback).where(feedback.c.id == row.id).values(sentiment=_sentiment(score)))


def after_update(row: Feedback, before: Feedback, ctx: HookContext) -> None:
    _refresh_topics(ctx.db, _topic_ids(ctx.db, row.id))


def before_delete(row: Feedback, ctx: HookContext) -> None:
    if row.status != 'new':
        raise HttpError(409, 'Only new feedback can be deleted')
    topic_ids = _topic_ids(ctx.db, row.id)
    ctx.db.execute(delete(feedback_topics).where(feedback_topics.c['_feedback_id'] == row.id))
    _refresh_topics(ctx.db, topic_ids)


def add_topic(row: Feedback, body: object, ctx: HookContext) -> Feedback:
    topic_id = _topic_id_of(body)
    if row.status == 'closed':
        raise HttpError(409, CLOSED_MESSAGE)
    _require_topic(ctx.db, topic_id)
    linked = _topic_ids(ctx.db, row.id)
    if topic_id in linked:
        return _read(ctx.db, row.id)
    if len(linked) >= MAX_TOPICS:
        raise HttpError(409, 'A piece of feedback can have at most 5 topics')
    ctx.db.execute(insert(feedback_topics).values({'_feedback_id': row.id, '_topic_id': topic_id}))
    _refresh_topics(ctx.db, [topic_id])
    return _read(ctx.db, row.id)


def remove_topic(row: Feedback, body: object, ctx: HookContext) -> Feedback:
    topic_id = _topic_id_of(body)
    if row.status == 'closed':
        raise HttpError(409, CLOSED_MESSAGE)
    _require_topic(ctx.db, topic_id)
    if topic_id not in _topic_ids(ctx.db, row.id):
        return _read(ctx.db, row.id)
    ctx.db.execute(
        delete(feedback_topics).where(
            (feedback_topics.c['_feedback_id'] == row.id) & (feedback_topics.c['_topic_id'] == topic_id)
        )
    )
    _refresh_topics(ctx.db, [topic_id])
    return _read(ctx.db, row.id)


def triage(row: Feedback, before: Feedback, body: object, ctx: HookContext) -> Feedback:
    if not _topic_ids(ctx.db, row.id):
        raise HttpError(409, 'Triage needs at least one topic')
    return _read(ctx.db, row.id)
