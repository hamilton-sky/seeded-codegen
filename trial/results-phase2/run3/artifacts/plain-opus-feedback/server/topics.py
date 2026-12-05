"""The /topics router."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Response
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from server.db import Feedback, FeedbackTopic, SessionDep, Topic
from server.schemas import ApiError, TopicBody, now_utc, to_store
from server.service import feedback_many, get_topic, topic_json, topic_stats

router = APIRouter()


def _check_unique(session: Session, name: str, own_id: str | None = None) -> None:
    stmt = select(Topic.id).where(func.lower(Topic.name) == name.lower())
    for tid in session.scalars(stmt):
        if tid != own_id:
            raise ApiError(409, f"a topic named '{name}' already exists")


@router.get("")
def list_topics(session: SessionDep) -> list[dict[str, Any]]:
    rows = list(session.scalars(select(Topic).order_by(Topic.name)))
    stats = topic_stats(session)
    return [topic_json(r, stats) for r in rows]


@router.post("", status_code=201)
def create_topic(body: TopicBody, session: SessionDep) -> dict[str, Any]:
    _check_unique(session, body.name)
    row = Topic(id=str(uuid.uuid4()), name=body.name, created_at=to_store(now_utc()))
    session.add(row)
    session.commit()
    return topic_json(row, {})


@router.get("/{topic_id}")
def read_topic(topic_id: str, session: SessionDep) -> dict[str, Any]:
    row = get_topic(session, topic_id)
    return topic_json(row, topic_stats(session, [row.id]))


@router.patch("/{topic_id}")
def update_topic(
    topic_id: str, body: TopicBody, session: SessionDep
) -> dict[str, Any]:
    row = get_topic(session, topic_id)
    _check_unique(session, body.name, row.id)
    row.name = body.name
    session.commit()
    return topic_json(row, topic_stats(session, [row.id]))


@router.delete("/{topic_id}", status_code=204)
def delete_topic(topic_id: str, session: SessionDep) -> Response:
    row = get_topic(session, topic_id)
    session.execute(delete(FeedbackTopic).where(FeedbackTopic.topic_id == row.id))
    session.delete(row)
    session.commit()
    return Response(status_code=204)


@router.get("/{topic_id}/feedback")
def topic_feedback(topic_id: str, session: SessionDep) -> list[dict[str, Any]]:
    row = get_topic(session, topic_id)
    rows = list(
        session.scalars(
            select(Feedback)
            .join(FeedbackTopic, FeedbackTopic.feedback_id == Feedback.id)
            .where(FeedbackTopic.topic_id == row.id)
            .order_by(Feedback.received_at.desc(), Feedback.created_at.desc())
        )
    )
    return feedback_many(session, rows)
