import uuid
from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.errors import conflict
from server.schemas import TopicCreate, TopicPatch
from server.service import feedback_many, get_topic, session_for, topic_json_many
from server.tables import Feedback, FeedbackTopic, Topic

router = APIRouter()


def _name_taken(session: Session, name: str, except_id: str | None = None) -> None:
    existing = session.scalars(select(Topic).where(func.lower(Topic.name) == name.lower())).first()
    if existing is not None and existing.id != except_id:
        raise conflict(f'A topic named "{name}" already exists')


@router.get("")
async def list_topics(request: Request) -> list[dict[str, Any]]:
    with session_for(request) as session:
        topics = session.scalars(select(Topic).order_by(Topic.name)).all()
        return topic_json_many(session, topics)


@router.post("", status_code=201)
async def create_topic(request: Request, body: TopicCreate) -> dict[str, Any]:
    with session_for(request) as session:
        _name_taken(session, body.name)
        topic = Topic(id=str(uuid.uuid4()), name=body.name)
        session.add(topic)
        session.commit()
        return topic_json_many(session, [topic])[0]


@router.get("/{topic_id}")
async def read_topic(request: Request, topic_id: str) -> dict[str, Any]:
    with session_for(request) as session:
        return topic_json_many(session, [get_topic(session, topic_id)])[0]


@router.patch("/{topic_id}")
async def update_topic(request: Request, topic_id: str, body: TopicPatch) -> dict[str, Any]:
    with session_for(request) as session:
        topic = get_topic(session, topic_id)
        if body.name is not None:
            _name_taken(session, body.name, except_id=topic.id)
            topic.name = body.name
        session.commit()
        return topic_json_many(session, [topic])[0]


@router.delete("/{topic_id}", status_code=204)
async def delete_topic(request: Request, topic_id: str) -> Response:
    with session_for(request) as session:
        topic = get_topic(session, topic_id)
        for link in session.scalars(select(FeedbackTopic).where(FeedbackTopic.topic_id == topic.id)):
            session.delete(link)
        session.flush()
        session.delete(topic)
        session.commit()
    return Response(status_code=204)


@router.get("/{topic_id}/feedback")
async def topic_feedback(request: Request, topic_id: str) -> list[dict[str, Any]]:
    with session_for(request) as session:
        topic = get_topic(session, topic_id)
        rows = session.scalars(
            select(Feedback)
            .join(FeedbackTopic, FeedbackTopic.feedback_id == Feedback.id)
            .where(FeedbackTopic.topic_id == topic.id)
            .order_by(Feedback.received_at.desc(), Feedback.seq.desc())
        ).all()
        return feedback_many(session, rows)
