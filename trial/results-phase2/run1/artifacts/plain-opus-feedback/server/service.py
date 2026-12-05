"""Shared reads and writes used by both routers."""

import json
import uuid
from typing import Any, NoReturn

from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from server.schemas import sentiment_of
from server.tables import Feedback, FeedbackTopic, Topic
from server.timeutil import to_api


def fail(status: int, message: str) -> NoReturn:
    raise HTTPException(status_code=status, detail=message)


def new_id() -> str:
    return str(uuid.uuid4())


def get_feedback(session: Session, feedback_id: str) -> Feedback:
    row = session.get(Feedback, feedback_id)
    if row is None:
        fail(404, f"Feedback {feedback_id} not found")
    return row


def get_topic(session: Session, topic_id: str) -> Topic:
    row = session.get(Topic, topic_id)
    if row is None:
        fail(404, f"Topic {topic_id} not found")
    return row


def topic_ids_of(session: Session, feedback_ids: list[str]) -> dict[str, list[str]]:
    result: dict[str, list[str]] = {fid: [] for fid in feedback_ids}
    if not feedback_ids:
        return result
    links = session.execute(
        select(FeedbackTopic.feedback_id, FeedbackTopic.topic_id)
        .where(FeedbackTopic.feedback_id.in_(feedback_ids))
        .order_by(FeedbackTopic.feedback_id, FeedbackTopic.position)
    ).all()
    for feedback_id, topic_id in links:
        result[str(feedback_id)].append(str(topic_id))
    return result


def feedback_json(row: Feedback, topic_ids: list[str]) -> dict[str, Any]:
    areas: list[str] = json.loads(row.areas)
    return {
        "id": row.id,
        "score": row.score,
        "comment": row.comment,
        "channel": row.channel,
        "areas": areas,
        "topicIds": topic_ids,
        "customerEmail": row.customer_email,
        "receivedAt": to_api(row.received_at),
        "sentiment": sentiment_of(row.score),
        "status": row.status,
    }


def feedback_out(session: Session, row: Feedback) -> dict[str, Any]:
    return feedback_json(row, topic_ids_of(session, [row.id])[row.id])


def feedback_list_out(session: Session, rows: list[Feedback]) -> list[dict[str, Any]]:
    links = topic_ids_of(session, [row.id for row in rows])
    return [feedback_json(row, links[row.id]) for row in rows]


def check_topics_exist(session: Session, topic_ids: list[str]) -> None:
    if not topic_ids:
        return
    found = set(session.scalars(select(Topic.id).where(Topic.id.in_(topic_ids))).all())
    for topic_id in topic_ids:
        if topic_id not in found:
            fail(400, f"topicIds: unknown topic {topic_id}")


def set_topics(session: Session, feedback_id: str, topic_ids: list[str]) -> None:
    session.execute(delete(FeedbackTopic).where(FeedbackTopic.feedback_id == feedback_id))
    for position, topic_id in enumerate(topic_ids):
        session.add(FeedbackTopic(feedback_id=feedback_id, topic_id=topic_id, position=position))
    session.flush()


def topic_stats(session: Session, topic_ids: list[str]) -> dict[str, tuple[int, float | None]]:
    stats: dict[str, tuple[int, float | None]] = {tid: (0, None) for tid in topic_ids}
    if not topic_ids:
        return stats
    rows = session.execute(
        select(FeedbackTopic.topic_id, func.count(Feedback.id), func.avg(Feedback.score))
        .join(Feedback, Feedback.id == FeedbackTopic.feedback_id)
        .where(FeedbackTopic.topic_id.in_(topic_ids))
        .group_by(FeedbackTopic.topic_id)
    ).all()
    for topic_id, count, average in rows:
        stats[str(topic_id)] = (
            int(count),
            None if average is None or int(count) == 0 else round(float(average), 2),
        )
    return stats


def topic_json(row: Topic, stats: tuple[int, float | None]) -> dict[str, Any]:
    return {
        "id": row.id,
        "name": row.name,
        "feedbackCount": stats[0],
        "averageScore": stats[1],
    }


def topic_out(session: Session, row: Topic) -> dict[str, Any]:
    return topic_json(row, topic_stats(session, [row.id])[row.id])
