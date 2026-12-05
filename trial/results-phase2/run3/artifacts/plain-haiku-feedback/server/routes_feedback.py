"""The /feedback resource, its moves and its topic links."""

import json
from datetime import datetime
from typing import Annotated, Any
from uuid import uuid4

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from server.db import get_session
from server.domain import (
    MAX_TOPICS,
    ensure_topics_exist,
    feedback_out,
    load_feedback,
    load_topic,
    replace_topic_links,
    to_naive_utc,
    topic_ids_by_feedback,
    topic_ids_of,
    utc_now_naive,
)
from server.errors import ApiError
from server.schemas import Area, Channel, FeedbackWrite, Sentiment, Status
from server.tables import FeedbackRow, FeedbackTopicRow

router = APIRouter(prefix="/feedback", tags=["feedback"])

Db = Annotated[Session, Depends(get_session)]


def _answer(session: Session, row: FeedbackRow) -> dict[str, Any]:
    session.commit()
    return feedback_out(row, topic_ids_of(session, row.id))


@router.get("")
def list_feedback(
    session: Db,
    q: Annotated[str | None, Query()] = None,
    channel: Annotated[Channel | None, Query()] = None,
    areas: Annotated[list[Area] | None, Query()] = None,
    topic_ids: Annotated[list[str] | None, Query(alias="topicIds")] = None,
    status: Annotated[Status | None, Query()] = None,
    sentiment: Annotated[Sentiment | None, Query()] = None,
    score_gte: Annotated[int | None, Query(alias="score.gte", ge=0, le=10)] = None,
    score_lte: Annotated[int | None, Query(alias="score.lte", ge=0, le=10)] = None,
    received_gte: Annotated[datetime | None, Query(alias="receivedAt.gte")] = None,
    received_lt: Annotated[datetime | None, Query(alias="receivedAt.lt")] = None,
    limit: Annotated[int, Query(ge=1, le=1000)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    conditions: list[ColumnElement[bool]] = []
    # Every word must appear in the comment or the email, in any order and any case.
    for word in (q or "").split():
        pattern = word.lower()
        conditions.append(
            or_(
                func.lower(FeedbackRow.comment).contains(pattern, autoescape=True),
                func.lower(FeedbackRow.customer_email).contains(pattern, autoescape=True),
            )
        )
    if channel is not None:
        conditions.append(FeedbackRow.channel == channel)
    for area in areas or []:
        conditions.append(FeedbackRow.areas.like(f'%"{area}"%'))
    for topic_id in topic_ids or []:
        conditions.append(
            FeedbackRow.id.in_(select(FeedbackTopicRow.feedback_id).where(FeedbackTopicRow.topic_id == topic_id))
        )
    if status is not None:
        conditions.append(FeedbackRow.status == status)
    if sentiment == "detractor":
        conditions.append(FeedbackRow.score <= 6)
    elif sentiment == "passive":
        conditions.append(FeedbackRow.score.between(7, 8))
    elif sentiment == "promoter":
        conditions.append(FeedbackRow.score >= 9)
    if score_gte is not None:
        conditions.append(FeedbackRow.score >= score_gte)
    if score_lte is not None:
        conditions.append(FeedbackRow.score <= score_lte)
    if received_gte is not None:
        conditions.append(FeedbackRow.received_at >= to_naive_utc(received_gte))
    if received_lt is not None:
        conditions.append(FeedbackRow.received_at < to_naive_utc(received_lt))

    statement = select(FeedbackRow)
    count_statement = select(func.count()).select_from(FeedbackRow)
    for condition in conditions:
        statement = statement.where(condition)
        count_statement = count_statement.where(condition)
    total = session.scalar(count_statement) or 0
    rows = session.scalars(
        statement.order_by(FeedbackRow.received_at.desc(), FeedbackRow.id).limit(limit).offset(offset)
    ).all()
    topics = topic_ids_by_feedback(session, [row.id for row in rows])
    return {"items": [feedback_out(row, topics.get(row.id, [])) for row in rows], "total": int(total)}


@router.post("", status_code=201)
def create_feedback(body: FeedbackWrite, session: Db) -> dict[str, Any]:
    if body.score is None or body.comment is None or body.channel is None:
        raise ApiError(400, "score, comment and channel are required")
    topic_ids = body.topic_ids or []
    ensure_topics_exist(session, topic_ids)
    row = FeedbackRow(
        id=str(uuid4()),
        score=body.score,
        comment=body.comment,
        channel=body.channel,
        areas=json.dumps(body.areas or []),
        customer_email=body.customer_email,
        received_at=to_naive_utc(body.received_at) if body.received_at is not None else utc_now_naive(),
        status="new",
    )
    session.add(row)
    replace_topic_links(session, row.id, topic_ids)
    return _answer(session, row)


@router.get("/{feedback_id}")
def get_feedback(feedback_id: str, session: Db) -> dict[str, Any]:
    row = load_feedback(session, feedback_id)
    return feedback_out(row, topic_ids_of(session, row.id))


@router.patch("/{feedback_id}")
def update_feedback(feedback_id: str, body: FeedbackWrite, session: Db) -> dict[str, Any]:
    row = load_feedback(session, feedback_id)
    if row.status == "closed":
        raise ApiError(409, "closed feedback cannot be changed")
    ensure_topics_exist(session, body.topic_ids or [])
    if body.score is not None:
        row.score = body.score
    if body.comment is not None:
        row.comment = body.comment
    if body.channel is not None:
        row.channel = body.channel
    if body.areas is not None:
        row.areas = json.dumps(body.areas)
    if "customer_email" in body.model_fields_set:
        row.customer_email = body.customer_email
    if body.received_at is not None:
        row.received_at = to_naive_utc(body.received_at)
    if body.topic_ids is not None:
        replace_topic_links(session, row.id, body.topic_ids)
    return _answer(session, row)


@router.delete("/{feedback_id}", status_code=204)
def delete_feedback(feedback_id: str, session: Db) -> Response:
    row = load_feedback(session, feedback_id)
    if row.status != "new":
        raise ApiError(409, "only new feedback can be deleted")
    session.execute(delete(FeedbackTopicRow).where(FeedbackTopicRow.feedback_id == row.id))
    session.delete(row)
    session.commit()
    return Response(status_code=204)


@router.post("/{feedback_id}/triage")
def triage_feedback(feedback_id: str, session: Db) -> dict[str, Any]:
    row = load_feedback(session, feedback_id)
    if row.status != "new":
        raise ApiError(409, "only new feedback can be triaged")
    if not topic_ids_of(session, row.id):
        raise ApiError(409, "feedback needs at least one topic before it is triaged")
    row.status = "triaged"
    return _answer(session, row)


@router.post("/{feedback_id}/close")
def close_feedback(feedback_id: str, session: Db) -> dict[str, Any]:
    row = load_feedback(session, feedback_id)
    if row.status != "triaged":
        raise ApiError(409, "only triaged feedback can be closed")
    row.status = "closed"
    return _answer(session, row)


@router.post("/{feedback_id}/reopen")
def reopen_feedback(feedback_id: str, session: Db) -> dict[str, Any]:
    row = load_feedback(session, feedback_id)
    if row.status != "closed":
        raise ApiError(409, "only closed feedback can be reopened")
    row.status = "triaged"
    return _answer(session, row)


@router.put("/{feedback_id}/topics/{topic_id}")
def add_topic(feedback_id: str, topic_id: str, session: Db) -> dict[str, Any]:
    row = load_feedback(session, feedback_id)
    load_topic(session, topic_id)
    if row.status == "closed":
        raise ApiError(409, "closed feedback cannot be changed")
    current = topic_ids_of(session, row.id)
    if topic_id in current:
        return feedback_out(row, current)
    if len(current) >= MAX_TOPICS:
        raise ApiError(409, "feedback can have at most five topics")
    next_position = session.scalar(
        select(func.max(FeedbackTopicRow.position)).where(FeedbackTopicRow.feedback_id == row.id)
    )
    position = 0 if next_position is None else int(next_position) + 1
    session.add(FeedbackTopicRow(feedback_id=row.id, topic_id=topic_id, position=position))
    return _answer(session, row)


@router.delete("/{feedback_id}/topics/{topic_id}")
def remove_topic(feedback_id: str, topic_id: str, session: Db) -> dict[str, Any]:
    row = load_feedback(session, feedback_id)
    load_topic(session, topic_id)
    if row.status == "closed":
        raise ApiError(409, "closed feedback cannot be changed")
    session.execute(
        delete(FeedbackTopicRow).where(
            FeedbackTopicRow.feedback_id == row.id, FeedbackTopicRow.topic_id == topic_id
        )
    )
    return _answer(session, row)
