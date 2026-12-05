"""The /feedback router: CRUD, search and filters, moves and topic links."""

import json
from typing import Annotated, Any

from fastapi import APIRouter, Query, Request, Response
from sqlalchemy import ColumnElement, and_, func, or_, select
from sqlalchemy.orm import Session

from server.db import open_session
from server.schemas import (
    AREAS,
    CHANNELS,
    MAX_TOPICS,
    SENTIMENTS,
    STATUSES,
    FeedbackCreate,
    FeedbackPatch,
)
from server.service import (
    check_topics_exist,
    fail,
    feedback_list_out,
    feedback_out,
    get_feedback,
    get_topic,
    new_id,
    set_topics,
    topic_ids_of,
)
from server.tables import Feedback, FeedbackTopic
from server.timeutil import now_storage, parse_zoned, to_storage

router = APIRouter(prefix="/feedback", tags=["feedback"])


def _closed_refusal(row: Feedback) -> None:
    if row.status == "closed":
        fail(409, "Closed feedback cannot be changed; reopen it first")


def _time_param(name: str, value: str) -> str:
    try:
        return to_storage(parse_zoned(value))
    except ValueError as error:
        fail(400, f"{name}: {error}")


@router.get("")
async def list_feedback(
    request: Request,
    q: str | None = None,
    channel: str | None = None,
    areas: Annotated[list[str] | None, Query()] = None,
    topic_ids: Annotated[list[str] | None, Query(alias="topicIds")] = None,
    status: str | None = None,
    sentiment: str | None = None,
    score_gte: Annotated[int | None, Query(alias="score.gte")] = None,
    score_lte: Annotated[int | None, Query(alias="score.lte")] = None,
    received_gte: Annotated[str | None, Query(alias="receivedAt.gte")] = None,
    received_lt: Annotated[str | None, Query(alias="receivedAt.lt")] = None,
    limit: Annotated[int, Query(ge=1, le=1000)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    conditions: list[ColumnElement[bool]] = []
    if q:
        for word in q.lower().split():
            conditions.append(
                or_(
                    func.lower(Feedback.comment).contains(word, autoescape=True),
                    func.lower(func.coalesce(Feedback.customer_email, "")).contains(word, autoescape=True),
                )
            )
    if channel:
        if channel not in CHANNELS:
            fail(400, f"channel: must be one of {', '.join(CHANNELS)}")
        conditions.append(Feedback.channel == channel)
    for area in areas or []:
        if not area:
            continue
        if area not in AREAS:
            fail(400, f"areas: unknown area '{area}'")
        conditions.append(Feedback.areas.contains(f'"{area}"', autoescape=True))
    for topic_id in topic_ids or []:
        if not topic_id:
            continue
        conditions.append(
            Feedback.id.in_(select(FeedbackTopic.feedback_id).where(FeedbackTopic.topic_id == topic_id))
        )
    if status:
        if status not in STATUSES:
            fail(400, f"status: must be one of {', '.join(STATUSES)}")
        conditions.append(Feedback.status == status)
    if sentiment:
        if sentiment not in SENTIMENTS:
            fail(400, f"sentiment: must be one of {', '.join(SENTIMENTS)}")
        if sentiment == "detractor":
            conditions.append(Feedback.score <= 6)
        elif sentiment == "passive":
            conditions.append(and_(Feedback.score >= 7, Feedback.score <= 8))
        else:
            conditions.append(Feedback.score >= 9)
    if score_gte is not None:
        conditions.append(Feedback.score >= score_gte)
    if score_lte is not None:
        conditions.append(Feedback.score <= score_lte)
    if received_gte:
        conditions.append(Feedback.received_at >= _time_param("receivedAt.gte", received_gte))
    if received_lt:
        conditions.append(Feedback.received_at < _time_param("receivedAt.lt", received_lt))

    with open_session(request) as session:
        base = select(Feedback).where(*conditions)
        total = session.scalar(select(func.count()).select_from(base.subquery())) or 0
        rows = list(
            session.scalars(
                base.order_by(Feedback.received_at.desc(), Feedback.created_at.desc())
                .limit(limit)
                .offset(offset)
            ).all()
        )
        return {"items": feedback_list_out(session, rows), "total": total}


@router.post("", status_code=201)
async def create_feedback(body: FeedbackCreate, request: Request) -> dict[str, Any]:
    with open_session(request) as session:
        check_topics_exist(session, body.topic_ids)
        now = now_storage()
        row = Feedback(
            id=new_id(),
            score=body.score,
            comment=body.comment,
            channel=body.channel,
            areas=json.dumps(body.areas),
            customer_email=body.customer_email,
            received_at=body.received_at or now,
            created_at=now,
            status="new",
        )
        session.add(row)
        session.flush()
        set_topics(session, row.id, body.topic_ids)
        session.commit()
        return feedback_out(session, row)


@router.get("/{feedback_id}")
async def read_feedback(feedback_id: str, request: Request) -> dict[str, Any]:
    with open_session(request) as session:
        return feedback_out(session, get_feedback(session, feedback_id))


@router.patch("/{feedback_id}")
async def update_feedback(feedback_id: str, body: FeedbackPatch, request: Request) -> dict[str, Any]:
    given = body.model_fields_set
    for name, label in (
        ("score", "score"),
        ("comment", "comment"),
        ("channel", "channel"),
        ("areas", "areas"),
        ("topic_ids", "topicIds"),
        ("received_at", "receivedAt"),
    ):
        if name in given and getattr(body, name) is None:
            fail(400, f"{label}: may not be null")
    with open_session(request) as session:
        row = get_feedback(session, feedback_id)
        _closed_refusal(row)
        if body.score is not None:
            row.score = body.score
        if body.comment is not None:
            row.comment = body.comment
        if body.channel is not None:
            row.channel = body.channel
        if body.areas is not None:
            row.areas = json.dumps(body.areas)
        if "customer_email" in given:
            row.customer_email = body.customer_email
        if body.received_at is not None:
            row.received_at = body.received_at
        if body.topic_ids is not None:
            check_topics_exist(session, body.topic_ids)
            set_topics(session, row.id, body.topic_ids)
        session.commit()
        return feedback_out(session, row)


@router.delete("/{feedback_id}", status_code=204, response_class=Response)
async def delete_feedback(feedback_id: str, request: Request) -> Response:
    with open_session(request) as session:
        row = get_feedback(session, feedback_id)
        if row.status != "new":
            fail(409, f"Only new feedback can be deleted; this one is {row.status}")
        set_topics(session, row.id, [])
        session.delete(row)
        session.commit()
    return Response(status_code=204)


def _topic_count(session: Session, feedback_id: str) -> int:
    return len(topic_ids_of(session, [feedback_id])[feedback_id])


@router.post("/{feedback_id}/triage")
async def triage_feedback(feedback_id: str, request: Request) -> dict[str, Any]:
    with open_session(request) as session:
        row = get_feedback(session, feedback_id)
        if row.status != "new":
            fail(409, f"Only new feedback can be triaged; this one is {row.status}")
        if _topic_count(session, row.id) == 0:
            fail(409, "Give the feedback at least one topic before triaging it")
        row.status = "triaged"
        session.commit()
        return feedback_out(session, row)


@router.post("/{feedback_id}/close")
async def close_feedback(feedback_id: str, request: Request) -> dict[str, Any]:
    with open_session(request) as session:
        row = get_feedback(session, feedback_id)
        if row.status != "triaged":
            fail(409, f"Only triaged feedback can be closed; this one is {row.status}")
        row.status = "closed"
        session.commit()
        return feedback_out(session, row)


@router.post("/{feedback_id}/reopen")
async def reopen_feedback(feedback_id: str, request: Request) -> dict[str, Any]:
    with open_session(request) as session:
        row = get_feedback(session, feedback_id)
        if row.status != "closed":
            fail(409, f"Only closed feedback can be reopened; this one is {row.status}")
        row.status = "triaged"
        session.commit()
        return feedback_out(session, row)


@router.put("/{feedback_id}/topics/{topic_id}")
async def add_topic(feedback_id: str, topic_id: str, request: Request) -> dict[str, Any]:
    with open_session(request) as session:
        row = get_feedback(session, feedback_id)
        get_topic(session, topic_id)
        _closed_refusal(row)
        current = topic_ids_of(session, [row.id])[row.id]
        if topic_id in current:
            return feedback_out(session, row)
        if len(current) >= MAX_TOPICS:
            fail(409, f"Feedback can have at most {MAX_TOPICS} topics")
        set_topics(session, row.id, [*current, topic_id])
        session.commit()
        return feedback_out(session, row)


@router.delete("/{feedback_id}/topics/{topic_id}")
async def remove_topic(feedback_id: str, topic_id: str, request: Request) -> dict[str, Any]:
    with open_session(request) as session:
        row = get_feedback(session, feedback_id)
        get_topic(session, topic_id)
        _closed_refusal(row)
        current = topic_ids_of(session, [row.id])[row.id]
        if topic_id in current:
            set_topics(session, row.id, [tid for tid in current if tid != topic_id])
            session.commit()
        return feedback_out(session, row)
