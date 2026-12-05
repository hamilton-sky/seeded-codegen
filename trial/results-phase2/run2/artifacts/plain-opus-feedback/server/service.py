from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from typing import Any

from fastapi import Request
from sqlalchemy import Engine, func, select
from sqlalchemy.orm import Session

from server.errors import bad_request, not_found
from server.schemas import format_utc, sentiment_of
from server.tables import Feedback, FeedbackTopic, Topic


@contextmanager
def session_for(request: Request) -> Iterator[Session]:
    engine: Engine = request.app.state.engine
    with Session(engine, expire_on_commit=False) as session:
        yield session


def split_areas(stored: str) -> list[str]:
    return [a for a in stored.split("|") if a]


def join_areas(areas: Sequence[str]) -> str:
    return "|" + "|".join(areas) + "|" if areas else ""


def topic_ids_of(session: Session, feedback_ids: Sequence[str]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {fid: [] for fid in feedback_ids}
    if not feedback_ids:
        return out
    rows = session.execute(
        select(FeedbackTopic.feedback_id, FeedbackTopic.topic_id)
        .where(FeedbackTopic.feedback_id.in_(list(feedback_ids)))
        .order_by(FeedbackTopic.id)
    ).all()
    for fid, tid in rows:
        out[fid].append(tid)
    return out


def feedback_json(fb: Feedback, topic_ids: list[str]) -> dict[str, Any]:
    return {
        "id": fb.id,
        "score": fb.score,
        "comment": fb.comment,
        "channel": fb.channel,
        "areas": split_areas(fb.areas),
        "topicIds": topic_ids,
        "customerEmail": fb.customer_email,
        "receivedAt": format_utc(fb.received_at),
        "sentiment": sentiment_of(fb.score),
        "status": fb.status,
    }


def feedback_many(session: Session, rows: Sequence[Feedback]) -> list[dict[str, Any]]:
    links = topic_ids_of(session, [r.id for r in rows])
    return [feedback_json(r, links[r.id]) for r in rows]


def feedback_one(session: Session, fb: Feedback) -> dict[str, Any]:
    return feedback_many(session, [fb])[0]


def get_feedback(session: Session, feedback_id: str) -> Feedback:
    fb = session.get(Feedback, feedback_id)
    if fb is None:
        raise not_found(f"Feedback {feedback_id} not found")
    return fb


def get_topic(session: Session, topic_id: str) -> Topic:
    topic = session.get(Topic, topic_id)
    if topic is None:
        raise not_found(f"Topic {topic_id} not found")
    return topic


def check_topics_exist(session: Session, topic_ids: Sequence[str]) -> None:
    if not topic_ids:
        return
    found = set(session.scalars(select(Topic.id).where(Topic.id.in_(list(topic_ids)))).all())
    missing = [t for t in topic_ids if t not in found]
    if missing:
        raise bad_request(f"topicIds: unknown topic {missing[0]}")


def set_topics(session: Session, feedback_id: str, topic_ids: Sequence[str]) -> None:
    for link in session.scalars(select(FeedbackTopic).where(FeedbackTopic.feedback_id == feedback_id)):
        session.delete(link)
    session.flush()
    for tid in topic_ids:
        session.add(FeedbackTopic(feedback_id=feedback_id, topic_id=tid))


def topic_json_many(session: Session, topics: Sequence[Topic]) -> list[dict[str, Any]]:
    ids = [t.id for t in topics]
    stats: dict[str, tuple[int, float | None]] = {}
    if ids:
        rows = session.execute(
            select(FeedbackTopic.topic_id, func.count(Feedback.id), func.avg(Feedback.score))
            .join(Feedback, Feedback.id == FeedbackTopic.feedback_id)
            .where(FeedbackTopic.topic_id.in_(ids))
            .group_by(FeedbackTopic.topic_id)
        ).all()
        for tid, count, avg in rows:
            stats[tid] = (int(count), None if avg is None else float(avg))
    out: list[dict[str, Any]] = []
    for t in topics:
        count, avg = stats.get(t.id, (0, None))
        out.append(
            {
                "id": t.id,
                "name": t.name,
                "feedbackCount": count,
                "averageScore": None if not count or avg is None else round(avg + 1e-9, 2),
            }
        )
    return out
