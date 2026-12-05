from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from server.errors import ApiError
from server.models import FeedbackAreaRow, FeedbackRow, FeedbackTopicRow, TopicRow
from server.schemas import SENTIMENT_RANGES

MAX_TOPICS = 5

Stats = dict[str, tuple[int, float]]


def new_id() -> str:
    return str(uuid.uuid4())


def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0, tzinfo=None)


def parse_time(raw: str, label: str) -> datetime:
    """Parse a date-time that must carry a zone; return it as naive UTC."""
    try:
        value = datetime.fromisoformat(raw)
    except ValueError:
        raise ApiError(400, f"{label} must be a date and time such as 2026-11-28T18:20:00Z") from None
    if value.tzinfo is None:
        raise ApiError(400, f"{label} must include a time zone")
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def parse_received(raw: str) -> datetime:
    value = parse_time(raw, "receivedAt")
    if value > utc_now():
        raise ApiError(400, "receivedAt cannot be in the future")
    return value


def fmt_time(value: datetime) -> str:
    return value.strftime("%Y-%m-%dT%H:%M:%SZ")


def sentiment_of(score: int) -> str:
    if score <= 6:
        return "detractor"
    if score <= 8:
        return "passive"
    return "promoter"


def feedback_json(fb: FeedbackRow) -> dict[str, object]:
    return {
        "id": fb.id,
        "score": fb.score,
        "comment": fb.comment,
        "channel": fb.channel,
        "areas": [a.area for a in fb.areas],
        "topicIds": [t.topic_id for t in fb.topics],
        "customerEmail": fb.customer_email,
        "receivedAt": fmt_time(fb.received_at),
        "sentiment": sentiment_of(fb.score),
        "status": fb.status,
    }


def topic_stats(db: Session) -> Stats:
    rows = db.execute(
        select(
            FeedbackTopicRow.topic_id,
            func.count(),
            func.avg(FeedbackRow.score),
        )
        .join(FeedbackRow, FeedbackRow.id == FeedbackTopicRow.feedback_id)
        .group_by(FeedbackTopicRow.topic_id)
    ).all()
    return {str(tid): (int(count), float(avg)) for tid, count, avg in rows}


def topic_json(topic: TopicRow, stats: Stats) -> dict[str, object]:
    count, avg = stats.get(topic.id, (0, 0.0))
    return {
        "id": topic.id,
        "name": topic.name,
        "feedbackCount": count,
        "averageScore": round(avg, 2) if count else None,
    }


def get_topic(db: Session, topic_id: str) -> TopicRow:
    topic = db.get(TopicRow, topic_id)
    if topic is None:
        raise ApiError(404, "topic not found")
    return topic


def get_feedback(db: Session, feedback_id: str) -> FeedbackRow:
    fb = db.get(FeedbackRow, feedback_id)
    if fb is None:
        raise ApiError(404, "feedback not found")
    return fb


def check_topic_ids(db: Session, ids: list[str]) -> None:
    if not ids:
        return
    found = set(db.scalars(select(TopicRow.id).where(TopicRow.id.in_(ids))).all())
    if len(found) != len(set(ids)):
        raise ApiError(400, "topicIds names a topic that does not exist")


def topic_name_taken(db: Session, name: str, exclude_id: str | None) -> bool:
    stmt = select(TopicRow.id).where(TopicRow.name == name)
    if exclude_id is not None:
        stmt = stmt.where(TopicRow.id != exclude_id)
    return db.scalars(stmt).first() is not None


def assert_open(fb: FeedbackRow) -> None:
    if fb.status == "closed":
        raise ApiError(409, "closed feedback cannot be changed")


def set_areas(db: Session, fb: FeedbackRow, areas: list[str]) -> None:
    fb.areas.clear()
    db.flush()
    fb.areas.extend(
        FeedbackAreaRow(feedback_id=fb.id, area=area, position=i) for i, area in enumerate(areas)
    )


def set_topics(db: Session, fb: FeedbackRow, topic_ids: list[str]) -> None:
    fb.topics.clear()
    db.flush()
    fb.topics.extend(
        FeedbackTopicRow(feedback_id=fb.id, topic_id=tid, position=i)
        for i, tid in enumerate(topic_ids)
    )


def link_topic(fb: FeedbackRow, topic_id: str) -> None:
    if any(link.topic_id == topic_id for link in fb.topics):
        return
    if len(fb.topics) >= MAX_TOPICS:
        raise ApiError(409, "a piece of feedback has at most five topics")
    position = max((link.position for link in fb.topics), default=-1) + 1
    fb.topics.append(FeedbackTopicRow(feedback_id=fb.id, topic_id=topic_id, position=position))


def unlink_topic(fb: FeedbackRow, topic_id: str) -> None:
    for link in list(fb.topics):
        if link.topic_id == topic_id:
            fb.topics.remove(link)


def remove_topic(db: Session, topic: TopicRow) -> None:
    on_closed = db.scalars(
        select(FeedbackRow.id)
        .join(FeedbackTopicRow, FeedbackTopicRow.feedback_id == FeedbackRow.id)
        .where(FeedbackTopicRow.topic_id == topic.id, FeedbackRow.status == "closed")
        .limit(1)
    ).first()
    if on_closed is not None:
        raise ApiError(409, "this topic is on closed feedback, so it cannot be deleted")
    db.execute(delete(FeedbackTopicRow).where(FeedbackTopicRow.topic_id == topic.id))
    db.delete(topic)


def apply_move(fb: FeedbackRow, action: str) -> None:
    if action == "triage":
        if fb.status != "new":
            raise ApiError(409, "only new feedback can be triaged")
        if not fb.topics:
            raise ApiError(409, "feedback needs at least one topic before it is triaged")
        fb.status = "triaged"
    elif action == "close":
        if fb.status == "closed":
            raise ApiError(409, "feedback is already closed")
        fb.status = "closed"
    else:
        if fb.status != "closed":
            raise ApiError(409, "only closed feedback can be reopened")
        fb.status = "triaged"


def feedback_conditions(
    *,
    q: str | None,
    channel: str | None,
    areas: list[str],
    topic_id: str | None,
    status: str | None,
    sentiment: str | None,
    score_gte: int | None,
    score_lte: int | None,
    received_gte: datetime | None,
    received_lt: datetime | None,
) -> list[ColumnElement[bool]]:
    conds: list[ColumnElement[bool]] = []
    for word in (q or "").split():
        conds.append(
            or_(
                FeedbackRow.comment.icontains(word, autoescape=True),
                FeedbackRow.customer_email.icontains(word, autoescape=True),
            )
        )
    if channel is not None:
        conds.append(FeedbackRow.channel == channel)
    for area in areas:
        conds.append(
            FeedbackRow.id.in_(select(FeedbackAreaRow.feedback_id).where(FeedbackAreaRow.area == area))
        )
    if topic_id is not None:
        conds.append(
            FeedbackRow.id.in_(
                select(FeedbackTopicRow.feedback_id).where(FeedbackTopicRow.topic_id == topic_id)
            )
        )
    if status is not None:
        conds.append(FeedbackRow.status == status)
    if sentiment is not None:
        low, high = SENTIMENT_RANGES[sentiment]
        conds.append(FeedbackRow.score.between(low, high))
    if score_gte is not None:
        conds.append(FeedbackRow.score >= score_gte)
    if score_lte is not None:
        conds.append(FeedbackRow.score <= score_lte)
    if received_gte is not None:
        conds.append(FeedbackRow.received_at >= received_gte)
    if received_lt is not None:
        conds.append(FeedbackRow.received_at < received_lt)
    return conds
