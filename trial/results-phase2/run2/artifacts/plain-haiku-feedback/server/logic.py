from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session
from sqlalchemy.sql import Select

from server.common import iso_utc, sentiment_of, to_naive_utc
from server.db import Feedback, FeedbackTopic, Topic

SENTIMENT_BANDS: dict[str, tuple[int | None, int | None]] = {
    "detractor": (None, 6),
    "passive": (7, 8),
    "promoter": (9, None),
}


@dataclass(frozen=True)
class FeedbackFilter:
    q: str | None = None
    channel: str | None = None
    areas: tuple[str, ...] = ()
    topic_id: str | None = None
    status: str | None = None
    sentiment: str | None = None
    score_gte: int | None = None
    score_lte: int | None = None
    received_gte: datetime | None = None
    received_lt: datetime | None = None


def filtered(f: FeedbackFilter) -> Select[tuple[Feedback]]:
    stmt = select(Feedback)
    for word in (f.q or "").split():
        stmt = stmt.where(
            or_(
                Feedback.comment.contains(word, autoescape=True),
                Feedback.customer_email.contains(word, autoescape=True),
            )
        )
    if f.channel is not None:
        stmt = stmt.where(Feedback.channel == f.channel)
    for area in f.areas:
        stmt = stmt.where(Feedback.areas_json.contains(json.dumps(area), autoescape=True))
    if f.topic_id is not None:
        linked = select(FeedbackTopic.feedback_id).where(FeedbackTopic.topic_id == f.topic_id)
        stmt = stmt.where(Feedback.id.in_(linked))
    if f.status is not None:
        stmt = stmt.where(Feedback.status == f.status)
    if f.sentiment is not None:
        low, high = SENTIMENT_BANDS[f.sentiment]
        if low is not None:
            stmt = stmt.where(Feedback.score >= low)
        if high is not None:
            stmt = stmt.where(Feedback.score <= high)
    if f.score_gte is not None:
        stmt = stmt.where(Feedback.score >= f.score_gte)
    if f.score_lte is not None:
        stmt = stmt.where(Feedback.score <= f.score_lte)
    if f.received_gte is not None:
        stmt = stmt.where(Feedback.received_at >= to_naive_utc(f.received_gte))
    if f.received_lt is not None:
        stmt = stmt.where(Feedback.received_at < to_naive_utc(f.received_lt))
    return stmt


def list_feedback(session: Session, f: FeedbackFilter, limit: int, offset: int) -> tuple[list[Feedback], int]:
    base = filtered(f)
    total = session.scalar(select(func.count()).select_from(base.subquery())) or 0
    rows = session.scalars(
        base.order_by(Feedback.received_at.desc(), Feedback.id).limit(limit).offset(offset)
    ).all()
    return list(rows), int(total)


def feedback_out(fb: Feedback) -> dict[str, Any]:
    return {
        "id": fb.id,
        "score": fb.score,
        "comment": fb.comment,
        "channel": fb.channel,
        "areas": json.loads(fb.areas_json),
        "topicIds": [link.topic_id for link in fb.links],
        "customerEmail": fb.customer_email,
        "receivedAt": iso_utc(fb.received_at),
        "sentiment": sentiment_of(fb.score),
        "status": fb.status,
    }


def feedback_as_body(fb: Feedback) -> dict[str, Any]:
    """The editable fields of a row, in the shape the create body uses."""
    return {
        "score": fb.score,
        "comment": fb.comment,
        "channel": fb.channel,
        "areas": json.loads(fb.areas_json),
        "topicIds": [link.topic_id for link in fb.links],
        "customerEmail": fb.customer_email,
        "receivedAt": iso_utc(fb.received_at),
    }


def set_links(session: Session, fb: Feedback, topic_ids: list[str]) -> None:
    fb.links.clear()
    session.flush()
    fb.links.extend(FeedbackTopic(topic_id=tid, position=i) for i, tid in enumerate(topic_ids))


def topic_stats(session: Session, topic_ids: list[str] | None = None) -> dict[str, tuple[int, float]]:
    stmt = (
        select(FeedbackTopic.topic_id, func.count(), func.avg(Feedback.score))
        .join(Feedback, Feedback.id == FeedbackTopic.feedback_id)
        .group_by(FeedbackTopic.topic_id)
    )
    if topic_ids is not None:
        stmt = stmt.where(FeedbackTopic.topic_id.in_(topic_ids))
    stats: dict[str, tuple[int, float]] = {}
    for topic_id, count, avg in session.execute(stmt).all():
        stats[str(topic_id)] = (int(count), round(float(avg), 2))
    return stats


def topic_out(topic: Topic, stats: dict[str, tuple[int, float]]) -> dict[str, Any]:
    found = stats.get(topic.id)
    return {
        "id": topic.id,
        "name": topic.name,
        "feedbackCount": found[0] if found else 0,
        "averageScore": found[1] if found else None,
    }


def topic_name_taken(session: Session, name: str, exclude_id: str | None = None) -> bool:
    stmt = select(Topic.id).where(Topic.name == name)
    if exclude_id is not None:
        stmt = stmt.where(Topic.id != exclude_id)
    return session.scalar(stmt) is not None


def closed_feedback_count(session: Session, topic_id: str) -> int:
    stmt = (
        select(func.count())
        .select_from(FeedbackTopic)
        .join(Feedback, Feedback.id == FeedbackTopic.feedback_id)
        .where(FeedbackTopic.topic_id == topic_id, Feedback.status == "closed")
    )
    return int(session.scalar(stmt) or 0)
