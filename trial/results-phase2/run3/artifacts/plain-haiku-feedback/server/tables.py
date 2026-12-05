"""SQLAlchemy tables. The schema itself is owned by the Alembic migrations in migrations/."""

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from server.db import Base


class TopicRow(Base):
    __tablename__ = "topics"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(40), unique=True)


class FeedbackRow(Base):
    __tablename__ = "feedback"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    score: Mapped[int] = mapped_column(Integer)
    comment: Mapped[str] = mapped_column(Text)
    channel: Mapped[str] = mapped_column(String(10))
    # JSON array of area names, without repeats.
    areas: Mapped[str] = mapped_column(Text)
    customer_email: Mapped[str | None] = mapped_column(String(254), nullable=True)
    # Naive UTC.
    received_at: Mapped[datetime] = mapped_column(DateTime)
    status: Mapped[str] = mapped_column(String(10))


class FeedbackTopicRow(Base):
    __tablename__ = "feedback_topics"

    feedback_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("feedback.id", ondelete="CASCADE"), primary_key=True
    )
    topic_id: Mapped[str] = mapped_column(String(36), ForeignKey("topics.id"), primary_key=True)
    position: Mapped[int] = mapped_column(Integer)
