"""SQLAlchemy tables. Money is stored in cents, quantities in thousandths."""

from __future__ import annotations

import time
import uuid

from sqlalchemy import BigInteger, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def new_id() -> str:
    return str(uuid.uuid4())


def now_ns() -> int:
    return time.time_ns()


class Base(DeclarativeBase):
    pass


class Ingredient(Base):
    __tablename__ = "ingredients"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(200), unique=True)
    unit: Mapped[str] = mapped_column(String(10))
    cost_cents: Mapped[int] = mapped_column(Integer)
    created: Mapped[int] = mapped_column(BigInteger, default=now_ns)


class Dish(Base):
    __tablename__ = "dishes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(200), unique=True)
    section: Mapped[str] = mapped_column(String(10))
    price_cents: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(10), default="draft")
    created: Mapped[int] = mapped_column(BigInteger, default=now_ns)

    lines: Mapped[list[DishLine]] = relationship(
        back_populates="dish", cascade="all, delete-orphan", order_by="DishLine.created"
    )


class DishLine(Base):
    __tablename__ = "dish_lines"
    __table_args__ = (UniqueConstraint("dish_id", "ingredient_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    dish_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("dishes.id", ondelete="CASCADE"), index=True
    )
    ingredient_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("ingredients.id"), index=True
    )
    quantity_milli: Mapped[int] = mapped_column(Integer)
    created: Mapped[int] = mapped_column(BigInteger, default=now_ns)

    dish: Mapped[Dish] = relationship(back_populates="lines")
    ingredient: Mapped[Ingredient] = relationship()
