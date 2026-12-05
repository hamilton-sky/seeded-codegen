import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import ColumnElement, and_, func, or_, select
from sqlalchemy.orm import Session

from server.errors import bad_request, conflict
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
    feedback_many,
    feedback_one,
    get_feedback,
    get_topic,
    join_areas,
    session_for,
    set_topics,
    topic_ids_of,
)
from server.tables import Feedback, FeedbackTopic

router = APIRouter()

SENTIMENT_RANGES = {"detractor": (0, 6), "passive": (7, 8), "promoter": (9, 10)}


def _int_param(name: str, raw: str, low: int, high: int) -> int:
    try:
        value = int(raw.strip())
    except ValueError:
        raise bad_request(f"{name}: must be a whole number") from None
    if value < low or value > high:
        raise bad_request(f"{name}: must be between {low} and {high}")
    return value


def _time_param(name: str, raw: str) -> datetime:
    text = raw.strip()
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        raise bad_request(f"{name}: must be an ISO 8601 date and time") from None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC).replace(tzinfo=None)


def _choices(name: str, values: list[str], allowed: tuple[str, ...]) -> list[str]:
    out: list[str] = []
    for raw in values:
        for part in raw.split(","):
            part = part.strip()
            if not part:
                continue
            if part not in allowed:
                raise bad_request(f"{name}: must be one of {', '.join(allowed)}")
            out.append(part)
    return out


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _require_open(fb: Feedback) -> None:
    if fb.status == "closed":
        raise conflict("Closed feedback cannot be changed; reopen it first")


@router.get("")
async def list_feedback(request: Request) -> dict[str, Any]:
    params = request.query_params
    conds: list[ColumnElement[bool]] = []

    q = params.get("q", "").strip()
    for word in q.split():
        pattern = f"%{_escape_like(word.lower())}%"
        conds.append(
            or_(
                func.lower(Feedback.comment).like(pattern, escape="\\"),
                func.lower(func.coalesce(Feedback.customer_email, "")).like(pattern, escape="\\"),
            )
        )
    channels = _choices("channel", params.getlist("channel"), CHANNELS)
    if channels:
        conds.append(Feedback.channel.in_(channels))
    for area in _choices("areas", params.getlist("areas") + params.getlist("area"), AREAS):
        conds.append(Feedback.areas.like(f"%|{area}|%"))
    statuses = _choices("status", params.getlist("status"), STATUSES)
    if statuses:
        conds.append(Feedback.status.in_(statuses))
    sentiments = _choices("sentiment", params.getlist("sentiment"), SENTIMENTS)
    if sentiments:
        conds.append(
            or_(*[Feedback.score.between(*SENTIMENT_RANGES[s]) for s in dict.fromkeys(sentiments)])
        )
    topic_values = [
        t.strip()
        for raw in params.getlist("topicIds") + params.getlist("topicId")
        for t in raw.split(",")
        if t.strip()
    ]
    for tid in dict.fromkeys(topic_values):
        conds.append(
            Feedback.id.in_(select(FeedbackTopic.feedback_id).where(FeedbackTopic.topic_id == tid))
        )
    if (raw := params.get("score.gte")) not in (None, ""):
        conds.append(Feedback.score >= _int_param("score.gte", raw, 0, 10))
    if (raw := params.get("score.lte")) not in (None, ""):
        conds.append(Feedback.score <= _int_param("score.lte", raw, 0, 10))
    if (raw := params.get("receivedAt.gte")) not in (None, ""):
        conds.append(Feedback.received_at >= _time_param("receivedAt.gte", raw))
    if (raw := params.get("receivedAt.lt")) not in (None, ""):
        conds.append(Feedback.received_at < _time_param("receivedAt.lt", raw))

    limit = 20
    if (raw := params.get("limit")) not in (None, ""):
        limit = _int_param("limit", raw, 1, 1000)
    offset = 0
    if (raw := params.get("offset")) not in (None, ""):
        offset = _int_param("offset", raw, 0, 10**9)

    where = and_(*conds) if conds else None
    with session_for(request) as session:
        count_stmt = select(func.count(Feedback.id))
        stmt = select(Feedback).order_by(Feedback.received_at.desc(), Feedback.seq.desc())
        if where is not None:
            count_stmt = count_stmt.where(where)
            stmt = stmt.where(where)
        total = session.scalar(count_stmt) or 0
        rows = session.scalars(stmt.limit(limit).offset(offset)).all()
        return {"items": feedback_many(session, rows), "total": total}


@router.post("", status_code=201)
async def create_feedback(request: Request, body: FeedbackCreate) -> dict[str, Any]:
    with session_for(request) as session:
        check_topics_exist(session, body.topic_ids)
        seq = (session.scalar(select(func.max(Feedback.seq))) or 0) + 1
        fb = Feedback(
            id=str(uuid.uuid4()),
            seq=seq,
            score=body.score,
            comment=body.comment,
            channel=body.channel,
            areas=join_areas(body.areas),
            customer_email=body.customer_email,
            received_at=body.received().astimezone(UTC).replace(tzinfo=None),
            status="new",
        )
        session.add(fb)
        session.flush()
        set_topics(session, fb.id, body.topic_ids)
        session.commit()
        return feedback_one(session, fb)


@router.get("/{feedback_id}")
async def read_feedback(request: Request, feedback_id: str) -> dict[str, Any]:
    with session_for(request) as session:
        return feedback_one(session, get_feedback(session, feedback_id))


@router.patch("/{feedback_id}")
async def update_feedback(request: Request, feedback_id: str, body: FeedbackPatch) -> dict[str, Any]:
    with session_for(request) as session:
        fb = get_feedback(session, feedback_id)
        fields = body.model_fields_set
        if body.topic_ids is not None:
            check_topics_exist(session, body.topic_ids)
        _require_open(fb)
        if body.score is not None:
            fb.score = body.score
        if body.comment is not None:
            fb.comment = body.comment
        if body.channel is not None:
            fb.channel = body.channel
        if body.areas is not None:
            fb.areas = join_areas(body.areas)
        if "customer_email" in fields:
            fb.customer_email = body.customer_email
        if body.received_at is not None:
            fb.received_at = datetime.fromisoformat(body.received_at).astimezone(UTC).replace(tzinfo=None)
        if body.topic_ids is not None:
            set_topics(session, fb.id, body.topic_ids)
        session.commit()
        return feedback_one(session, fb)


@router.delete("/{feedback_id}", status_code=204)
async def delete_feedback(request: Request, feedback_id: str) -> Response:
    with session_for(request) as session:
        fb = get_feedback(session, feedback_id)
        if fb.status != "new":
            raise conflict(f"Only new feedback can be deleted; this one is {fb.status}")
        for link in session.scalars(select(FeedbackTopic).where(FeedbackTopic.feedback_id == fb.id)):
            session.delete(link)
        session.flush()
        session.delete(fb)
        session.commit()
    return Response(status_code=204)


def _move(session: Session, fb: Feedback, move: str) -> None:
    if move == "triage":
        if fb.status != "new":
            raise conflict(f"Only new feedback can be triaged; this one is {fb.status}")
        if not topic_ids_of(session, [fb.id])[fb.id]:
            raise conflict("Give the feedback at least one topic before triaging it")
        fb.status = "triaged"
    elif move == "close":
        if fb.status != "triaged":
            raise conflict(f"Only triaged feedback can be closed; this one is {fb.status}")
        fb.status = "closed"
    elif move == "reopen":
        if fb.status != "closed":
            raise conflict(f"Only closed feedback can be reopened; this one is {fb.status}")
        fb.status = "triaged"


@router.post("/{feedback_id}/triage")
async def triage(request: Request, feedback_id: str) -> dict[str, Any]:
    return _do_move(request, feedback_id, "triage")


@router.post("/{feedback_id}/close")
async def close(request: Request, feedback_id: str) -> dict[str, Any]:
    return _do_move(request, feedback_id, "close")


@router.post("/{feedback_id}/reopen")
async def reopen(request: Request, feedback_id: str) -> dict[str, Any]:
    return _do_move(request, feedback_id, "reopen")


def _do_move(request: Request, feedback_id: str, move: str) -> dict[str, Any]:
    with session_for(request) as session:
        fb = get_feedback(session, feedback_id)
        _move(session, fb, move)
        session.commit()
        return feedback_one(session, fb)


@router.put("/{feedback_id}/topics/{topic_id}")
async def add_topic(request: Request, feedback_id: str, topic_id: str) -> dict[str, Any]:
    with session_for(request) as session:
        fb = get_feedback(session, feedback_id)
        get_topic(session, topic_id)
        _require_open(fb)
        current = topic_ids_of(session, [fb.id])[fb.id]
        if topic_id not in current:
            if len(current) >= MAX_TOPICS:
                raise conflict(f"Feedback can have at most {MAX_TOPICS} topics")
            session.add(FeedbackTopic(feedback_id=fb.id, topic_id=topic_id))
            session.commit()
        return feedback_one(session, fb)


@router.delete("/{feedback_id}/topics/{topic_id}")
async def remove_topic(request: Request, feedback_id: str, topic_id: str) -> dict[str, Any]:
    with session_for(request) as session:
        fb = get_feedback(session, feedback_id)
        get_topic(session, topic_id)
        _require_open(fb)
        link = session.scalars(
            select(FeedbackTopic).where(
                FeedbackTopic.feedback_id == fb.id, FeedbackTopic.topic_id == topic_id
            )
        ).first()
        if link is not None:
            session.delete(link)
            session.commit()
        return feedback_one(session, fb)
