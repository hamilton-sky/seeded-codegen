"""SQLAlchemy tables. The schema itself is created by the Alembic migrations."""

from sqlalchemy import ForeignKey, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Topic(Base):
    __tablename__ = "topics"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(40), unique=True)


class Feedback(Base):
    __tablename__ = "feedback"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    score: Mapped[int] = mapped_column(Integer)
    comment: Mapped[str] = mapped_column(Text)
    channel: Mapped[str] = mapped_column(String(10))
    areas: Mapped[str] = mapped_column(Text)  # JSON array of area names
    customer_email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    received_at: Mapped[str] = mapped_column(String(32))  # fixed-width UTC text, sorts in time order
    created_at: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(10))


class FeedbackTopic(Base):
    __tablename__ = "feedback_topics"

    feedback_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("feedback.id", ondelete="CASCADE"), primary_key=True
    )
    topic_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("topics.id", ondelete="CASCADE"), primary_key=True
    )
    position: Mapped[int] = mapped_column(Integer)
