from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Response
from fastapi.responses import JSONResponse
from sqlalchemy import func, select

from server.db import DbDep
from server.errors import ApiError
from server.models import FeedbackAreaRow, FeedbackRow, FeedbackTopicRow
from server.schemas import AREAS, CHANNELS, SENTIMENT_RANGES, STATUSES, FeedbackCreate, FeedbackPatch
from server.service import (
    apply_move,
    assert_open,
    check_topic_ids,
    feedback_conditions,
    feedback_json,
    get_feedback,
    get_topic,
    link_topic,
    new_id,
    parse_received,
    parse_time,
    set_areas,
    set_topics,
    unlink_topic,
    utc_now,
)

router = APIRouter()


@router.get("")
def list_feedback(
    db: DbDep,
    q: Annotated[str | None, Query()] = None,
    channel: Annotated[str | None, Query()] = None,
    areas: Annotated[list[str] | None, Query()] = None,
    topicIds: Annotated[str | None, Query()] = None,
    status: Annotated[str | None, Query()] = None,
    sentiment: Annotated[str | None, Query()] = None,
    score_gte: Annotated[int | None, Query(alias="score.gte")] = None,
    score_lte: Annotated[int | None, Query(alias="score.lte")] = None,
    received_gte: Annotated[str | None, Query(alias="receivedAt.gte")] = None,
    received_lt: Annotated[str | None, Query(alias="receivedAt.lt")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> JSONResponse:
    if channel is not None and channel not in CHANNELS:
        raise ApiError(400, "channel must be one of email, app, phone, store")
    if status is not None and status not in STATUSES:
        raise ApiError(400, "status must be one of new, triaged, closed")
    if sentiment is not None and sentiment not in SENTIMENT_RANGES:
        raise ApiError(400, "sentiment must be one of detractor, passive, promoter")
    for area in areas or []:
        if area not in AREAS:
            raise ApiError(400, "areas holds an unknown area")
    conds = feedback_conditions(
        q=q,
        channel=channel,
        areas=list(areas or []),
        topic_id=topicIds,
        status=status,
        sentiment=sentiment,
        score_gte=score_gte,
        score_lte=score_lte,
        received_gte=parse_time(received_gte, "receivedAt.gte") if received_gte is not None else None,
        received_lt=parse_time(received_lt, "receivedAt.lt") if received_lt is not None else None,
    )
    stmt = select(FeedbackRow)
    count_stmt = select(func.count()).select_from(FeedbackRow)
    for cond in conds:
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)
    rows = db.scalars(
        stmt.order_by(FeedbackRow.received_at.desc(), FeedbackRow.id).offset(offset).limit(limit)
    ).all()
    total = db.scalar(count_stmt) or 0
    return JSONResponse({"items": [feedback_json(r) for r in rows], "total": total})


@router.post("")
def create_feedback(body: FeedbackCreate, db: DbDep) -> JSONResponse:
    check_topic_ids(db, body.topic_ids)
    received = parse_received(body.received_at) if body.received_at is not None else utc_now()
    fb = FeedbackRow(
        id=new_id(),
        score=body.score,
        comment=body.comment,
        channel=body.channel,
        customer_email=body.customer_email,
        received_at=received,
        status="new",
    )
    fb.areas = [FeedbackAreaRow(feedback_id=fb.id, area=a, position=i) for i, a in enumerate(body.areas)]
    fb.topics = [
        FeedbackTopicRow(feedback_id=fb.id, topic_id=tid, position=i)
        for i, tid in enumerate(body.topic_ids)
    ]
    db.add(fb)
    db.commit()
    return JSONResponse(feedback_json(fb), status_code=201)


@router.get("/{feedback_id}")
def get_one_feedback(feedback_id: str, db: DbDep) -> JSONResponse:
    return JSONResponse(feedback_json(get_feedback(db, feedback_id)))


@router.patch("/{feedback_id}")
def patch_feedback(feedback_id: str, body: FeedbackPatch, db: DbDep) -> JSONResponse:
    fb = get_feedback(db, feedback_id)
    assert_open(fb)
    if body.topic_ids is not None:
        check_topic_ids(db, body.topic_ids)
    if body.score is not None:
        fb.score = body.score
    if body.comment is not None:
        fb.comment = body.comment
    if body.channel is not None:
        fb.channel = body.channel
    if "customer_email" in body.model_fields_set:
        fb.customer_email = body.customer_email
    if body.received_at is not None:
        fb.received_at = parse_received(body.received_at)
    if body.areas is not None:
        set_areas(db, fb, body.areas)
    if body.topic_ids is not None:
        set_topics(db, fb, body.topic_ids)
    db.commit()
    return JSONResponse(feedback_json(fb))


@router.delete("/{feedback_id}")
def delete_feedback(feedback_id: str, db: DbDep) -> Response:
    fb = get_feedback(db, feedback_id)
    if fb.status != "new":
        raise ApiError(409, "only new feedback can be deleted")
    db.delete(fb)
    db.commit()
    return Response(status_code=204)


@router.post("/{feedback_id}/{action}")
def move_feedback(feedback_id: str, action: str, db: DbDep) -> JSONResponse:
    if action not in ("triage", "close", "reopen"):
        raise ApiError(404, "no such route")
    fb = get_feedback(db, feedback_id)
    apply_move(fb, action)
    db.commit()
    return JSONResponse(feedback_json(fb))


@router.put("/{feedback_id}/topics/{topic_id}")
def add_topic_link(feedback_id: str, topic_id: str, db: DbDep) -> JSONResponse:
    fb = get_feedback(db, feedback_id)
    topic = get_topic(db, topic_id)
    assert_open(fb)
    link_topic(fb, topic.id)
    db.commit()
    return JSONResponse(feedback_json(fb))


@router.delete("/{feedback_id}/topics/{topic_id}")
def remove_topic_link(feedback_id: str, topic_id: str, db: DbDep) -> JSONResponse:
    fb = get_feedback(db, feedback_id)
    topic = get_topic(db, topic_id)
    assert_open(fb)
    unlink_topic(fb, topic.id)
    db.commit()
    return JSONResponse(feedback_json(fb))
