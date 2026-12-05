"""Hand-written rules for Feedback: the hooks the generated router calls and the handlers of its custom actions.

hookSets: sentiment, receivedAt.

Rules kept here:
- sentiment is worked out from the score (0-6 detractor, 7-8 passive, 9-10 promoter);
- receivedAt defaults to now and may not be in the future;
- a piece of feedback has at most five topics;
- closed feedback never changes; only new feedback may be deleted;
- triage needs at least one topic;
- every topic's feedbackCount and averageScore follow the feedback that has it.
"""

import datetime

import sqlalchemy as sa
from sqlalchemy import Connection

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.feedback import CreateFeedback, Feedback, UpdateFeedback
from server.tables.feedback import feedback as feedback_table
from server.tables.feedback import feedback_topics
from server.tables.topic import topics as topics_table

MAX_TOPICS = 5


def sentiment_of(score: int) -> str:
    """The usual grouping of a 0 to 10 score."""
    if score <= 6:
        return "detractor"
    if score <= 8:
        return "passive"
    return "promoter"


def _now_iso() -> str:
    now = datetime.datetime.now(datetime.UTC)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def _check_not_future(value: str | None) -> None:
    if value is None:
        return
    try:
        moment = datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=datetime.UTC)
    if moment > datetime.datetime.now(datetime.UTC) + datetime.timedelta(seconds=1):
        raise HttpError(400, "Received at can't be in the future")


def _topic_count(conn: Connection, feedback_id: str) -> int:
    return int(
        conn.execute(
            sa.select(sa.func.count()).select_from(feedback_topics).where(feedback_topics.c._feedback_id == feedback_id)
        ).scalar_one()
    )


def refresh_topic_stats(conn: Connection, exclude_feedback: str | None = None) -> None:
    """Works out every topic's feedbackCount and averageScore again (leaving out one feedback about to go)."""
    ft = feedback_topics
    f = feedback_table
    cond = ft.c._topic_id == topics_table.c.id
    joined_cond = sa.and_(cond, ft.c._feedback_id == f.c.id)
    if exclude_feedback is not None:
        cond = sa.and_(cond, ft.c._feedback_id != exclude_feedback)
        joined_cond = sa.and_(joined_cond, ft.c._feedback_id != exclude_feedback)
    count_q = sa.select(sa.func.count()).select_from(ft).where(cond).scalar_subquery()
    avg_q = (
        sa.select(sa.func.round(sa.func.avg(f.c.score), 2))
        .select_from(ft.join(f, ft.c._feedback_id == f.c.id))
        .where(joined_cond)
        .scalar_subquery()
    )
    conn.execute(sa.update(topics_table).values(feedback_count=count_q, average_score=avg_q))


def _settle(conn: Connection, row_id: str) -> None:
    """After a write: the sentiment, the topic limit and the topic stats."""
    current = conn.execute(sa.select(feedback_table.c.score).where(feedback_table.c.id == row_id)).scalar_one()
    conn.execute(
        sa.update(feedback_table).where(feedback_table.c.id == row_id).values(sentiment=sentiment_of(int(current)))
    )
    if _topic_count(conn, row_id) > MAX_TOPICS:
        raise HttpError(409, "A piece of feedback can have at most five topics")
    refresh_topic_stats(conn)


def before_create(input: CreateFeedback, ctx: HookContext) -> CreateFeedback:
    """Defaults receivedAt to now and refuses a time in the future."""
    if input.received_at is None:
        return input.model_copy(update={"received_at": _now_iso()})
    _check_not_future(input.received_at)
    return input


def after_create(row: Feedback, ctx: HookContext) -> None:
    """Sets the sentiment, checks the topic limit and updates the topics' stats."""
    _settle(ctx.db, row.id)


def before_update(row: Feedback, change: Change[UpdateFeedback], ctx: HookContext) -> None:
    """Closed feedback is kept as it is; a new receivedAt may not be in the future."""
    if row.status == "closed":
        raise HttpError(409, "Closed feedback can't be changed: reopen it first")
    if change.op != "counter":
        _check_not_future(change.input.received_at)


def after_update(row: Feedback, before: Feedback, ctx: HookContext) -> None:
    """Sets the sentiment again, checks the topic limit and updates the topics' stats."""
    _settle(ctx.db, row.id)


def before_delete(row: Feedback, ctx: HookContext) -> None:
    """Only new feedback may be deleted; the topics' stats leave it out."""
    if row.status != "new":
        raise HttpError(409, "Only new feedback can be deleted")
    ctx.db.execute(sa.delete(feedback_topics).where(feedback_topics.c._feedback_id == row.id))
    refresh_topic_stats(ctx.db, exclude_feedback=row.id)


def triage(row: Feedback, before: Feedback, body: object, ctx: HookContext) -> Feedback:
    """new -> triaged: only once the feedback has at least one topic."""
    if _topic_count(ctx.db, row.id) < 1:
        raise HttpError(409, "Give the feedback at least one topic before triaging it")
    return row
