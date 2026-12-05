from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from server.common import ApiError, get_session, parse_body
from server.db import Feedback, FeedbackTopic, Topic, new_id
from server.logic import (
    closed_feedback_count,
    feedback_out,
    topic_name_taken,
    topic_out,
    topic_stats,
)
from server.models import TopicBody

router = APIRouter()


def _topic_or_404(session: Session, topic_id: str) -> Topic:
    topic = session.get(Topic, topic_id)
    if topic is None:
        raise ApiError(404, "topic not found")
    return topic


@router.get("")
def list_topics(session: Session = Depends(get_session)) -> list[dict[str, Any]]:
    topics = session.scalars(select(Topic).order_by(Topic.name)).all()
    stats = topic_stats(session)
    return [topic_out(t, stats) for t in topics]


@router.post("", status_code=201)
def create_topic(body: dict[str, Any], session: Session = Depends(get_session)) -> dict[str, Any]:
    data = parse_body(TopicBody, body)
    if topic_name_taken(session, data.name):
        raise ApiError(409, "a topic with that name already exists")
    topic = Topic(id=new_id(), name=data.name)
    session.add(topic)
    session.commit()
    return topic_out(topic, {})


@router.get("/{topic_id}")
def get_topic(topic_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    topic = _topic_or_404(session, topic_id)
    return topic_out(topic, topic_stats(session, [topic_id]))


@router.patch("/{topic_id}")
def update_topic(
    topic_id: str, body: dict[str, Any], session: Session = Depends(get_session)
) -> dict[str, Any]:
    topic = _topic_or_404(session, topic_id)
    data = parse_body(TopicBody, {"name": topic.name, **body})
    if topic_name_taken(session, data.name, exclude_id=topic_id):
        raise ApiError(409, "a topic with that name already exists")
    topic.name = data.name
    session.commit()
    return topic_out(topic, topic_stats(session, [topic_id]))


@router.delete("/{topic_id}", status_code=204)
def delete_topic(topic_id: str, session: Session = Depends(get_session)) -> Response:
    topic = _topic_or_404(session, topic_id)
    if closed_feedback_count(session, topic_id) > 0:
        raise ApiError(409, "closed feedback keeps its topics, so this topic cannot be deleted")
    session.execute(delete(FeedbackTopic).where(FeedbackTopic.topic_id == topic_id))
    session.delete(topic)
    session.commit()
    return Response(status_code=204)


@router.get("/{topic_id}/feedback")
def topic_feedback(topic_id: str, session: Session = Depends(get_session)) -> list[dict[str, Any]]:
    _topic_or_404(session, topic_id)
    stmt = (
        select(Feedback)
        .join(FeedbackTopic, FeedbackTopic.feedback_id == Feedback.id)
        .where(FeedbackTopic.topic_id == topic_id)
        .order_by(Feedback.received_at.desc(), Feedback.id)
    )
    return [feedback_out(f) for f in session.scalars(stmt).all()]
