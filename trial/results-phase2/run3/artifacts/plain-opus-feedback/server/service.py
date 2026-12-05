"""Reads and serialisation shared by the routers."""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.db import Feedback, FeedbackTopic, Topic
from server.schemas import ApiError, from_store, sentiment_of


def get_feedback(session: Session, feedback_id: str) -> Feedback:
    row = session.get(Feedback, feedback_id)
    if row is None:
        raise ApiError(404, f"feedback {feedback_id} not found")
    return row


def get_topic(session: Session, topic_id: str) -> Topic:
    row = session.get(Topic, topic_id)
    if row is None:
        raise ApiError(404, f"topic {topic_id} not found")
    return row


def topic_ids_of(session: Session, feedback_ids: list[str]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {fid: [] for fid in feedback_ids}
    if not feedback_ids:
        return out
    rows = session.execute(
        select(FeedbackTopic.feedback_id, FeedbackTopic.topic_id)
        .where(FeedbackTopic.feedback_id.in_(feedback_ids))
        .order_by(FeedbackTopic.position)
    ).all()
    for fid, tid in rows:
        out[fid].append(tid)
    return out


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
        "receivedAt": from_store(row.received_at),
        "sentiment": sentiment_of(row.score),
        "status": row.status,
    }


def feedback_many(session: Session, rows: list[Feedback]) -> list[dict[str, Any]]:
    links = topic_ids_of(session, [r.id for r in rows])
    return [feedback_json(r, links[r.id]) for r in rows]


def feedback_one(session: Session, row: Feedback) -> dict[str, Any]:
    return feedback_many(session, [row])[0]


def topic_stats(session: Session, topic_ids: list[str] | None = None) -> dict[str, tuple[int, float | None]]:
    stmt = (
        select(FeedbackTopic.topic_id, func.count(Feedback.id), func.avg(Feedback.score))
        .join(Feedback, Feedback.id == FeedbackTopic.feedback_id)
        .group_by(FeedbackTopic.topic_id)
    )
    if topic_ids is not None:
        stmt = stmt.where(FeedbackTopic.topic_id.in_(topic_ids))
    out: dict[str, tuple[int, float | None]] = {}
    for tid, count, avg in session.execute(stmt).all():
        out[tid] = (int(count), None if avg is None else round(float(avg), 2))
    return out


def topic_json(row: Topic, stats: dict[str, tuple[int, float | None]]) -> dict[str, Any]:
    count, avg = stats.get(row.id, (0, None))
    return {"id": row.id, "name": row.name, "feedbackCount": count, "averageScore": avg}
