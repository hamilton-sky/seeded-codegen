"""SQLAlchemy tables. The schema itself is created by the migrations in migrations/."""

from sqlalchemy import Integer, String, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Ingredient(Base):
    __tablename__ = "ingredients"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True)
    unit: Mapped[str] = mapped_column(String(8))
    cost_cents: Mapped[int] = mapped_column(Integer)


class Dish(Base):
    __tablename__ = "dishes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True)
    section: Mapped[str] = mapped_column(String(16))
    price_cents: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16))


class DishLine(Base):
    __tablename__ = "dish_lines"
    __table_args__ = (UniqueConstraint("dish_id", "ingredient_id", name="uq_dish_line_ingredient"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    dish_id: Mapped[str] = mapped_column(String(36), index=True)
    ingredient_id: Mapped[str] = mapped_column(String(36), index=True)
    quantity_milli: Mapped[int] = mapped_column(Integer)
