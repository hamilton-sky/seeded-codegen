"""The /topics resource and the feedback that carries each topic."""

from typing import Annotated, Any
from uuid import uuid4

from fastapi import APIRouter, Depends, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from server.db import get_session
from server.domain import (
    ensure_name_free,
    feedback_out,
    load_topic,
    topic_ids_by_feedback,
    topic_out,
    topic_stats,
)
from server.errors import ApiError
from server.schemas import TopicWrite
from server.tables import FeedbackRow, FeedbackTopicRow, TopicRow

router = APIRouter(prefix="/topics", tags=["topics"])

Db = Annotated[Session, Depends(get_session)]


@router.get("")
def list_topics(session: Db) -> list[dict[str, Any]]:
    stats = topic_stats(session)
    rows = session.scalars(select(TopicRow).order_by(TopicRow.name)).all()
    return [topic_out(row, stats) for row in rows]


@router.post("", status_code=201)
def create_topic(body: TopicWrite, session: Db) -> dict[str, Any]:
    if body.name is None:
        raise ApiError(400, "name is required")
    ensure_name_free(session, body.name, None)
    row = TopicRow(id=str(uuid4()), name=body.name)
    session.add(row)
    session.commit()
    return topic_out(row, {})


@router.get("/{topic_id}")
def get_topic(topic_id: str, session: Db) -> dict[str, Any]:
    row = load_topic(session, topic_id)
    return topic_out(row, topic_stats(session))


@router.patch("/{topic_id}")
def update_topic(topic_id: str, body: TopicWrite, session: Db) -> dict[str, Any]:
    row = load_topic(session, topic_id)
    if body.name is not None:
        ensure_name_free(session, body.name, row.id)
        row.name = body.name
    session.commit()
    return topic_out(row, topic_stats(session))


@router.delete("/{topic_id}", status_code=204)
def delete_topic(topic_id: str, session: Db) -> Response:
    row = load_topic(session, topic_id)
    closed_link = session.scalar(
        select(FeedbackTopicRow.topic_id)
        .join(FeedbackRow, FeedbackRow.id == FeedbackTopicRow.feedback_id)
        .where(FeedbackTopicRow.topic_id == row.id, FeedbackRow.status == "closed")
        .limit(1)
    )
    if closed_link is not None:
        # Closed feedback is kept as it is, its topics included, so the topic stays.
        raise ApiError(409, "a closed feedback still has this topic, so it cannot be deleted")
    session.execute(delete(FeedbackTopicRow).where(FeedbackTopicRow.topic_id == row.id))
    session.delete(row)
    session.commit()
    return Response(status_code=204)


@router.get("/{topic_id}/feedback")
def topic_feedback(topic_id: str, session: Db) -> list[dict[str, Any]]:
    load_topic(session, topic_id)
    rows = session.scalars(
        select(FeedbackRow)
        .join(FeedbackTopicRow, FeedbackTopicRow.feedback_id == FeedbackRow.id)
        .where(FeedbackTopicRow.topic_id == topic_id)
        .order_by(FeedbackRow.received_at.desc(), FeedbackRow.id)
    ).all()
    topics = topic_ids_by_feedback(session, [row.id for row in rows])
    return [feedback_out(row, topics.get(row.id, [])) for row in rows]
