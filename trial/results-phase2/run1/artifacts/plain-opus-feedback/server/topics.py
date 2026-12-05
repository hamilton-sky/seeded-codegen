"""The /topics router."""

from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from server.db import open_session
from server.schemas import TopicCreate, TopicPatch
from server.service import (
    fail,
    feedback_list_out,
    get_topic,
    new_id,
    topic_json,
    topic_out,
    topic_stats,
)
from server.tables import Feedback, FeedbackTopic, Topic

router = APIRouter(prefix="/topics", tags=["topics"])


def _name_taken(name: str) -> str:
    return f"A topic named '{name}' already exists"


@router.get("")
async def list_topics(request: Request) -> list[dict[str, Any]]:
    with open_session(request) as session:
        rows = list(session.scalars(select(Topic).order_by(Topic.name)).all())
        stats = topic_stats(session, [row.id for row in rows])
        return [topic_json(row, stats[row.id]) for row in rows]


@router.post("", status_code=201)
async def create_topic(body: TopicCreate, request: Request) -> dict[str, Any]:
    with open_session(request) as session:
        if session.scalar(select(Topic.id).where(Topic.name == body.name)) is not None:
            fail(409, _name_taken(body.name))
        row = Topic(id=new_id(), name=body.name)
        session.add(row)
        try:
            session.commit()
        except IntegrityError:
            session.rollback()
            fail(409, _name_taken(body.name))
        return topic_out(session, row)


@router.get("/{topic_id}")
async def read_topic(topic_id: str, request: Request) -> dict[str, Any]:
    with open_session(request) as session:
        return topic_out(session, get_topic(session, topic_id))


@router.get("/{topic_id}/feedback")
async def topic_feedback(topic_id: str, request: Request) -> list[dict[str, Any]]:
    with open_session(request) as session:
        get_topic(session, topic_id)
        rows = list(
            session.scalars(
                select(Feedback)
                .join(FeedbackTopic, FeedbackTopic.feedback_id == Feedback.id)
                .where(FeedbackTopic.topic_id == topic_id)
                .order_by(Feedback.received_at.desc(), Feedback.created_at.desc())
            ).all()
        )
        return feedback_list_out(session, rows)


@router.patch("/{topic_id}")
async def update_topic(topic_id: str, body: TopicPatch, request: Request) -> dict[str, Any]:
    with open_session(request) as session:
        row = get_topic(session, topic_id)
        if "name" in body.model_fields_set:
            if body.name is None:
                fail(400, "name: must be 2 to 40 characters")
            other = session.scalar(select(Topic.id).where(Topic.name == body.name, Topic.id != row.id))
            if other is not None:
                fail(409, _name_taken(body.name))
            row.name = body.name
            try:
                session.commit()
            except IntegrityError:
                session.rollback()
                fail(409, _name_taken(body.name))
        return topic_out(session, row)


@router.delete("/{topic_id}", status_code=204, response_class=Response)
async def delete_topic(topic_id: str, request: Request) -> Response:
    with open_session(request) as session:
        row = get_topic(session, topic_id)
        session.execute(delete(FeedbackTopic).where(FeedbackTopic.topic_id == row.id))
        session.delete(row)
        session.commit()
    return Response(status_code=204)
