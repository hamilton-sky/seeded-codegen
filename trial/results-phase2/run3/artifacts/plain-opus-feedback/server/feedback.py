"""The /feedback router."""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import ColumnElement, delete, func, or_, select
from sqlalchemy.orm import Session

from server.db import Feedback, FeedbackTopic, SessionDep, Topic
from server.schemas import (
    AREAS,
    CHANNELS,
    MAX_TOPICS,
    SENTIMENTS,
    STATUSES,
    ApiError,
    FeedbackCreate,
    FeedbackPatch,
    now_utc,
    to_store,
)
from server.service import (
    feedback_many,
    feedback_one,
    get_feedback,
    get_topic,
    topic_ids_of,
)

router = APIRouter()


def _check_topics_exist(session: Session, topic_ids: list[str]) -> None:
    if not topic_ids:
        return
    found = set(session.scalars(select(Topic.id).where(Topic.id.in_(topic_ids))))
    for tid in topic_ids:
        if tid not in found:
            raise ApiError(400, f"unknown topic {tid}")


def _set_topics(session: Session, feedback_id: str, topic_ids: list[str]) -> None:
    session.execute(delete(FeedbackTopic).where(FeedbackTopic.feedback_id == feedback_id))
    for pos, tid in enumerate(topic_ids):
        session.add(FeedbackTopic(feedback_id=feedback_id, topic_id=tid, position=pos))


def _not_closed(row: Feedback) -> None:
    if row.status == "closed":
        raise ApiError(409, "closed feedback cannot be changed")


def _int_param(name: str, raw: str) -> int:
    try:
        return int(raw.strip())
    except ValueError:
        raise ApiError(400, f"{name} must be a whole number") from None


def _time_param(name: str, raw: str) -> str:
    text = raw.strip()
    if text.endswith(("z", "Z")):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        raise ApiError(400, f"{name} must be a date-time") from None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return to_store(dt)


def _one_of(name: str, raw: str, allowed: tuple[str, ...]) -> str:
    if raw not in allowed:
        raise ApiError(400, f"{name} must be one of {', '.join(allowed)}")
    return raw


@router.get("")
def list_feedback(request: Request, session: SessionDep) -> dict[str, Any]:
    params = request.query_params
    where: list[ColumnElement[bool]] = []

    q = params.get("q", "")
    for word in q.split():
        pattern = "%" + word.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        where.append(
            or_(
                func.lower(Feedback.comment).like(pattern, escape="\\"),
                func.lower(func.coalesce(Feedback.customer_email, "")).like(pattern, escape="\\"),
            )
        )
    if (v := params.get("channel")) not in (None, ""):
        where.append(Feedback.channel == _one_of("channel", v, CHANNELS))
    if (v := params.get("status")) not in (None, ""):
        where.append(Feedback.status == _one_of("status", v, STATUSES))
    if (v := params.get("sentiment")) not in (None, ""):
        s = _one_of("sentiment", v, SENTIMENTS)
        if s == "detractor":
            where.append(Feedback.score <= 6)
        elif s == "passive":
            where.append(Feedback.score.between(7, 8))
        else:
            where.append(Feedback.score >= 9)
    for raw in params.getlist("areas"):
        for area in (a.strip() for a in raw.split(",")):
            if area:
                _one_of("areas", area, AREAS)
                where.append(Feedback.areas.like(f'%"{area}"%'))
    for raw in params.getlist("topicIds"):
        for tid in (t.strip() for t in raw.split(",")):
            if tid:
                where.append(
                    Feedback.id.in_(
                        select(FeedbackTopic.feedback_id).where(FeedbackTopic.topic_id == tid)
                    )
                )
    if (v := params.get("score.gte")) not in (None, ""):
        where.append(Feedback.score >= _int_param("score.gte", v))
    if (v := params.get("score.lte")) not in (None, ""):
        where.append(Feedback.score <= _int_param("score.lte", v))
    if (v := params.get("receivedAt.gte")) not in (None, ""):
        where.append(Feedback.received_at >= _time_param("receivedAt.gte", v))
    if (v := params.get("receivedAt.lt")) not in (None, ""):
        where.append(Feedback.received_at < _time_param("receivedAt.lt", v))

    limit = 20
    if (v := params.get("limit")) not in (None, ""):
        limit = _int_param("limit", v)
        if limit < 0 or limit > 1000:
            raise ApiError(400, "limit must be from 0 to 1000")
    offset = 0
    if (v := params.get("offset")) not in (None, ""):
        offset = _int_param("offset", v)
        if offset < 0:
            raise ApiError(400, "offset must not be negative")

    total = session.scalar(select(func.count()).select_from(Feedback).where(*where)) or 0
    rows = list(
        session.scalars(
            select(Feedback)
            .where(*where)
            .order_by(Feedback.received_at.desc(), Feedback.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
    )
    return {"items": feedback_many(session, rows), "total": total}


@router.post("", status_code=201)
def create_feedback(body: FeedbackCreate, session: SessionDep) -> dict[str, Any]:
    _check_topics_exist(session, body.topic_ids)
    now = now_utc()
    row = Feedback(
        id=str(uuid.uuid4()),
        score=body.score,
        comment=body.comment,
        channel=body.channel,
        areas=json.dumps(body.areas),
        customer_email=body.customer_email,
        received_at=to_store(body.received_at or now),
        status="new",
        created_at=to_store(now),
    )
    session.add(row)
    session.flush()
    _set_topics(session, row.id, body.topic_ids)
    session.commit()
    return feedback_one(session, row)


@router.get("/{feedback_id}")
def read_feedback(feedback_id: str, session: SessionDep) -> dict[str, Any]:
    return feedback_one(session, get_feedback(session, feedback_id))


@router.patch("/{feedback_id}")
def update_feedback(
    feedback_id: str, body: FeedbackPatch, session: SessionDep
) -> dict[str, Any]:
    row = get_feedback(session, feedback_id)
    sent = body.model_fields_set
    for name in ("score", "comment", "channel", "areas", "topic_ids", "received_at"):
        if name in sent and getattr(body, name) is None:
            label = FeedbackPatch.model_fields[name].alias or name
            raise ApiError(400, f"{label} must not be null")
    _not_closed(row)
    if body.topic_ids is not None:
        _check_topics_exist(session, body.topic_ids)
    if body.score is not None:
        row.score = body.score
    if body.comment is not None:
        row.comment = body.comment
    if body.channel is not None:
        row.channel = body.channel
    if body.areas is not None:
        row.areas = json.dumps(body.areas)
    if "customer_email" in sent:
        row.customer_email = body.customer_email
    if body.received_at is not None:
        row.received_at = to_store(body.received_at)
    if body.topic_ids is not None:
        _set_topics(session, row.id, body.topic_ids)
    session.commit()
    return feedback_one(session, row)


@router.delete("/{feedback_id}", status_code=204)
def delete_feedback(feedback_id: str, session: SessionDep) -> Response:
    row = get_feedback(session, feedback_id)
    if row.status != "new":
        raise ApiError(409, f"only new feedback can be deleted; this one is {row.status}")
    session.execute(delete(FeedbackTopic).where(FeedbackTopic.feedback_id == row.id))
    session.delete(row)
    session.commit()
    return Response(status_code=204)


def _move(session: Session, feedback_id: str, allowed_from: str, to: str, verb: str) -> dict[str, Any]:
    row = get_feedback(session, feedback_id)
    if row.status != allowed_from:
        raise ApiError(409, f"cannot {verb} feedback that is {row.status}")
    row.status = to
    session.commit()
    return feedback_one(session, row)


@router.post("/{feedback_id}/triage")
def triage(feedback_id: str, session: SessionDep) -> dict[str, Any]:
    row = get_feedback(session, feedback_id)
    if row.status == "new" and not topic_ids_of(session, [row.id])[row.id]:
        raise ApiError(409, "give the feedback at least one topic before triaging it")
    return _move(session, feedback_id, "new", "triaged", "triage")


@router.post("/{feedback_id}/close")
def close(feedback_id: str, session: SessionDep) -> dict[str, Any]:
    return _move(session, feedback_id, "triaged", "closed", "close")


@router.post("/{feedback_id}/reopen")
def reopen(feedback_id: str, session: SessionDep) -> dict[str, Any]:
    return _move(session, feedback_id, "closed", "triaged", "reopen")


@router.put("/{feedback_id}/topics/{topic_id}")
def add_topic(feedback_id: str, topic_id: str, session: SessionDep) -> dict[str, Any]:
    row = get_feedback(session, feedback_id)
    get_topic(session, topic_id)
    current = topic_ids_of(session, [row.id])[row.id]
    if topic_id in current:
        _not_closed(row)
        return feedback_one(session, row)
    _not_closed(row)
    if len(current) >= MAX_TOPICS:
        raise ApiError(409, f"feedback may have at most {MAX_TOPICS} topics")
    session.add(FeedbackTopic(feedback_id=row.id, topic_id=topic_id, position=len(current)))
    session.commit()
    return feedback_one(session, row)


@router.delete("/{feedback_id}/topics/{topic_id}")
def remove_topic(feedback_id: str, topic_id: str, session: SessionDep) -> dict[str, Any]:
    row = get_feedback(session, feedback_id)
    get_topic(session, topic_id)
    _not_closed(row)
    current = topic_ids_of(session, [row.id])[row.id]
    if topic_id in current:
        _set_topics(session, row.id, [t for t in current if t != topic_id])
        session.commit()
    return feedback_one(session, row)
