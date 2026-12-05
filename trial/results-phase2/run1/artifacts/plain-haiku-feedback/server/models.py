from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class TopicRow(Base):
    __tablename__ = "topics"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(40), unique=True)


class FeedbackRow(Base):
    __tablename__ = "feedback"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    score: Mapped[int] = mapped_column(Integer)
    comment: Mapped[str] = mapped_column(Text)
    channel: Mapped[str] = mapped_column(String(16))
    customer_email: Mapped[str | None] = mapped_column(String(254), nullable=True)
    received_at: Mapped[datetime] = mapped_column(DateTime)  # naive, UTC
    status: Mapped[str] = mapped_column(String(16))

    areas: Mapped[list[FeedbackAreaRow]] = relationship(
        order_by="FeedbackAreaRow.position", cascade="all, delete-orphan"
    )
    topics: Mapped[list[FeedbackTopicRow]] = relationship(
        order_by="FeedbackTopicRow.position", cascade="all, delete-orphan"
    )


class FeedbackAreaRow(Base):
    __tablename__ = "feedback_areas"

    feedback_id: Mapped[str] = mapped_column(
        ForeignKey("feedback.id", ondelete="CASCADE"), primary_key=True
    )
    area: Mapped[str] = mapped_column(String(16), primary_key=True)
    position: Mapped[int] = mapped_column(Integer)


class FeedbackTopicRow(Base):
    __tablename__ = "feedback_topics"

    feedback_id: Mapped[str] = mapped_column(
        ForeignKey("feedback.id", ondelete="CASCADE"), primary_key=True
    )
    topic_id: Mapped[str] = mapped_column(
        ForeignKey("topics.id", ondelete="CASCADE"), primary_key=True
    )
    position: Mapped[int] = mapped_column(Integer)
