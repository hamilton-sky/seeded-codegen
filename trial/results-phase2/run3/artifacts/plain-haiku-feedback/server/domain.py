"""Shared rules and JSON shapes for topics and feedback."""

from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any
import json

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from server.errors import ApiError
from server.tables import FeedbackRow, FeedbackTopicRow, TopicRow

MAX_TOPICS = 5


def utc_now_naive() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None, microsecond=0)


def to_naive_utc(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ApiError(400, "time needs a zone, like 2026-11-28T18:20:00Z")
    return value.astimezone(UTC).replace(tzinfo=None)


def format_time(value: datetime) -> str:
    return value.strftime("%Y-%m-%dT%H:%M:%SZ")


def sentiment_of(score: int) -> str:
    if score <= 6:
        return "detractor"
    if score <= 8:
        return "passive"
    return "promoter"


def load_feedback(session: Session, feedback_id: str) -> FeedbackRow:
    row = session.get(FeedbackRow, feedback_id)
    if row is None:
        raise ApiError(404, f"no feedback with id {feedback_id}")
    return row


def load_topic(session: Session, topic_id: str) -> TopicRow:
    row = session.get(TopicRow, topic_id)
    if row is None:
        raise ApiError(404, f"no topic with id {topic_id}")
    return row


def ensure_topics_exist(session: Session, topic_ids: Sequence[str]) -> None:
    if not topic_ids:
        return
    found = set(session.scalars(select(TopicRow.id).where(TopicRow.id.in_(list(topic_ids)))).all())
    for topic_id in topic_ids:
        if topic_id not in found:
            raise ApiError(400, f"unknown topic {topic_id}")


def ensure_name_free(session: Session, name: str, own_id: str | None) -> None:
    taken = session.scalar(select(TopicRow).where(TopicRow.name == name))
    if taken is not None and taken.id != own_id:
        raise ApiError(409, f'a topic named "{name}" already exists')


def topic_ids_of(session: Session, feedback_id: str) -> list[str]:
    return list(
        session.scalars(
            select(FeedbackTopicRow.topic_id)
            .where(FeedbackTopicRow.feedback_id == feedback_id)
            .order_by(FeedbackTopicRow.position)
        ).all()
    )


def topic_ids_by_feedback(session: Session, feedback_ids: Sequence[str]) -> dict[str, list[str]]:
    if not feedback_ids:
        return {}
    rows = session.execute(
        select(FeedbackTopicRow.feedback_id, FeedbackTopicRow.topic_id)
        .where(FeedbackTopicRow.feedback_id.in_(list(feedback_ids)))
        .order_by(FeedbackTopicRow.position)
    ).all()
    result: dict[str, list[str]] = {}
    for feedback_id, topic_id in rows:
        result.setdefault(feedback_id, []).append(topic_id)
    return result


def replace_topic_links(session: Session, feedback_id: str, topic_ids: Sequence[str]) -> None:
    session.execute(delete(FeedbackTopicRow).where(FeedbackTopicRow.feedback_id == feedback_id))
    for position, topic_id in enumerate(topic_ids):
        session.add(FeedbackTopicRow(feedback_id=feedback_id, topic_id=topic_id, position=position))


def topic_stats(session: Session) -> dict[str, tuple[int, float]]:
    """Per topic: how many feedback have it, and their average score."""
    rows = session.execute(
        select(FeedbackTopicRow.topic_id, func.count(), func.avg(FeedbackRow.score))
        .join(FeedbackRow, FeedbackRow.id == FeedbackTopicRow.feedback_id)
        .group_by(FeedbackTopicRow.topic_id)
    ).all()
    return {topic_id: (int(count), float(average)) for topic_id, count, average in rows}


def topic_out(row: TopicRow, stats: dict[str, tuple[int, float]]) -> dict[str, Any]:
    found = stats.get(row.id)
    if found is None:
        return {"id": row.id, "name": row.name, "feedbackCount": 0, "averageScore": None}
    count, average = found
    return {"id": row.id, "name": row.name, "feedbackCount": count, "averageScore": round(average, 2)}


def feedback_out(row: FeedbackRow, topic_ids: list[str]) -> dict[str, Any]:
    return {
        "id": row.id,
        "score": row.score,
        "comment": row.comment,
        "channel": row.channel,
        "areas": json.loads(row.areas),
        "topicIds": topic_ids,
        "customerEmail": row.customer_email,
        "receivedAt": format_time(row.received_at),
        "sentiment": sentiment_of(row.score),
        "status": row.status,
    }
