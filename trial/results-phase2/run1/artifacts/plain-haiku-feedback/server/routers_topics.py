from __future__ import annotations

from fastapi import APIRouter, Response
from fastapi.responses import JSONResponse
from sqlalchemy import select

from server.db import DbDep
from server.errors import ApiError
from server.models import FeedbackRow, FeedbackTopicRow, TopicRow
from server.schemas import TopicCreate, TopicPatch
from server.service import (
    feedback_json,
    get_topic,
    new_id,
    remove_topic,
    topic_json,
    topic_name_taken,
    topic_stats,
)

router = APIRouter()


@router.get("")
def list_topics(db: DbDep) -> JSONResponse:
    stats = topic_stats(db)
    topics = db.scalars(select(TopicRow).order_by(TopicRow.name)).all()
    return JSONResponse([topic_json(t, stats) for t in topics])


@router.post("")
def create_topic(body: TopicCreate, db: DbDep) -> JSONResponse:
    if topic_name_taken(db, body.name, None):
        raise ApiError(409, "a topic with that name already exists")
    topic = TopicRow(id=new_id(), name=body.name)
    db.add(topic)
    db.commit()
    return JSONResponse(topic_json(topic, {}), status_code=201)


@router.get("/{topic_id}")
def get_one_topic(topic_id: str, db: DbDep) -> JSONResponse:
    topic = get_topic(db, topic_id)
    return JSONResponse(topic_json(topic, topic_stats(db)))


@router.patch("/{topic_id}")
def patch_topic(topic_id: str, body: TopicPatch, db: DbDep) -> JSONResponse:
    topic = get_topic(db, topic_id)
    if body.name is not None:
        if topic_name_taken(db, body.name, topic.id):
            raise ApiError(409, "a topic with that name already exists")
        topic.name = body.name
    db.commit()
    return JSONResponse(topic_json(topic, topic_stats(db)))


@router.delete("/{topic_id}")
def delete_topic(topic_id: str, db: DbDep) -> Response:
    topic = get_topic(db, topic_id)
    remove_topic(db, topic)
    db.commit()
    return Response(status_code=204)


@router.get("/{topic_id}/feedback")
def list_topic_feedback(topic_id: str, db: DbDep) -> JSONResponse:
    topic = get_topic(db, topic_id)
    rows = db.scalars(
        select(FeedbackRow)
        .join(FeedbackTopicRow, FeedbackTopicRow.feedback_id == FeedbackRow.id)
        .where(FeedbackTopicRow.topic_id == topic.id)
        .order_by(FeedbackRow.received_at.desc(), FeedbackRow.id)
    ).all()
    return JSONResponse([feedback_json(r) for r in rows])
