from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from server.common import ApiError, get_session, parse_body, to_naive_utc, utc_now
from server.db import Feedback, Topic, new_id
from server.logic import (
    FeedbackFilter,
    feedback_as_body,
    feedback_out,
    list_feedback,
    set_links,
)
from server.models import AREAS, CHANNELS, MAX_TOPICS, SENTIMENTS, STATUSES, FeedbackBody

router = APIRouter()

EDITABLE_KEYS = {"score", "comment", "channel", "areas", "topicIds", "customerEmail", "receivedAt"}


def _feedback_or_404(session: Session, feedback_id: str) -> Feedback:
    fb = session.get(Feedback, feedback_id)
    if fb is None:
        raise ApiError(404, "feedback not found")
    return fb


def _check_topics_exist(session: Session, topic_ids: list[str]) -> None:
    for tid in topic_ids:
        if session.get(Topic, tid) is None:
            raise ApiError(400, f"topicIds: unknown topic {tid}")


def _refuse_if_closed(fb: Feedback) -> None:
    if fb.status == "closed":
        raise ApiError(409, "closed feedback cannot be changed")


def _one_of(name: str, value: str | None, allowed: tuple[str, ...]) -> None:
    if value is not None and value not in allowed:
        raise ApiError(400, f"{name} must be one of {', '.join(allowed)}")


def _aware(name: str, value: datetime | None) -> None:
    if value is not None and value.tzinfo is None:
        raise ApiError(400, f"{name} needs a time zone, like 2026-11-28T18:20:00Z")


@router.get("")
def list_all(
    session: Session = Depends(get_session),
    q: str | None = None,
    channel: str | None = None,
    areas: list[str] = Query(default=[]),
    topicIds: str | None = None,
    status: str | None = None,
    sentiment: str | None = None,
    score_gte: int | None = Query(default=None, alias="score.gte", ge=0, le=10),
    score_lte: int | None = Query(default=None, alias="score.lte", ge=0, le=10),
    received_gte: datetime | None = Query(default=None, alias="receivedAt.gte"),
    received_lt: datetime | None = Query(default=None, alias="receivedAt.lt"),
    limit: int = Query(default=20, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    _one_of("channel", channel, CHANNELS)
    _one_of("status", status, STATUSES)
    _one_of("sentiment", sentiment, SENTIMENTS)
    for area in areas:
        _one_of("areas", area, AREAS)
    _aware("receivedAt.gte", received_gte)
    _aware("receivedAt.lt", received_lt)
    flt = FeedbackFilter(
        q=q,
        channel=channel or None,
        areas=tuple(areas),
        topic_id=topicIds or None,
        status=status or None,
        sentiment=sentiment or None,
        score_gte=score_gte,
        score_lte=score_lte,
        received_gte=received_gte,
        received_lt=received_lt,
    )
    rows, total = list_feedback(session, flt, limit, offset)
    return {"items": [feedback_out(f) for f in rows], "total": total}


@router.post("", status_code=201)
def create_feedback(body: dict[str, Any], session: Session = Depends(get_session)) -> dict[str, Any]:
    data = parse_body(FeedbackBody, body)
    _check_topics_exist(session, data.topic_ids)
    fb = Feedback(
        id=new_id(),
        score=data.score,
        comment=data.comment,
        channel=data.channel,
        areas_json=json.dumps(data.areas),
        customer_email=data.customer_email,
        received_at=to_naive_utc(data.received_at or utc_now()),
        status="new",
    )
    session.add(fb)
    set_links(session, fb, data.topic_ids)
    session.commit()
    return feedback_out(fb)


@router.get("/{feedback_id}")
def get_feedback(feedback_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    return feedback_out(_feedback_or_404(session, feedback_id))


@router.patch("/{feedback_id}")
def update_feedback(
    feedback_id: str, body: dict[str, Any], session: Session = Depends(get_session)
) -> dict[str, Any]:
    fb = _feedback_or_404(session, feedback_id)
    _refuse_if_closed(fb)
    merged = {**feedback_as_body(fb), **{k: v for k, v in body.items() if k in EDITABLE_KEYS}}
    data = parse_body(FeedbackBody, merged)
    _check_topics_exist(session, data.topic_ids)
    fb.score = data.score
    fb.comment = data.comment
    fb.channel = data.channel
    fb.areas_json = json.dumps(data.areas)
    fb.customer_email = data.customer_email
    fb.received_at = to_naive_utc(data.received_at or utc_now())
    set_links(session, fb, data.topic_ids)
    session.commit()
    return feedback_out(fb)


@router.delete("/{feedback_id}", status_code=204)
def delete_feedback(feedback_id: str, session: Session = Depends(get_session)) -> Response:
    fb = _feedback_or_404(session, feedback_id)
    if fb.status != "new":
        raise ApiError(409, "only new feedback can be deleted")
    session.delete(fb)
    session.commit()
    return Response(status_code=204)


@router.post("/{feedback_id}/triage")
def triage(feedback_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    fb = _feedback_or_404(session, feedback_id)
    if fb.status != "new":
        raise ApiError(409, "only new feedback can be triaged")
    if not fb.links:
        raise ApiError(409, "give the feedback at least one topic before triaging it")
    fb.status = "triaged"
    session.commit()
    return feedback_out(fb)


@router.post("/{feedback_id}/close")
def close(feedback_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    fb = _feedback_or_404(session, feedback_id)
    if fb.status == "closed":
        raise ApiError(409, "feedback is already closed")
    fb.status = "closed"
    session.commit()
    return feedback_out(fb)


@router.post("/{feedback_id}/reopen")
def reopen(feedback_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    fb = _feedback_or_404(session, feedback_id)
    if fb.status != "closed":
        raise ApiError(409, "only closed feedback can be reopened")
    fb.status = "triaged"
    session.commit()
    return feedback_out(fb)


@router.put("/{feedback_id}/topics/{topic_id}")
def add_topic(feedback_id: str, topic_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    fb = _feedback_or_404(session, feedback_id)
    if session.get(Topic, topic_id) is None:
        raise ApiError(404, "topic not found")
    _refuse_if_closed(fb)
    current = [link.topic_id for link in fb.links]
    if topic_id in current:
        return feedback_out(fb)
    if len(current) >= MAX_TOPICS:
        raise ApiError(409, "a piece of feedback has at most five topics")
    set_links(session, fb, [*current, topic_id])
    session.commit()
    return feedback_out(fb)


@router.delete("/{feedback_id}/topics/{topic_id}")
def remove_topic(feedback_id: str, topic_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    fb = _feedback_or_404(session, feedback_id)
    if session.get(Topic, topic_id) is None:
        raise ApiError(404, "topic not found")
    _refuse_if_closed(fb)
    current = [link.topic_id for link in fb.links]
    if topic_id in current:
        set_links(session, fb, [t for t in current if t != topic_id])
        session.commit()
    return feedback_out(fb)
