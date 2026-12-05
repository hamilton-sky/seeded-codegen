"""initial schema

Revision ID: 0001
Revises:
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ingredients",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False, unique=True),
        sa.Column("unit", sa.String(10), nullable=False),
        sa.Column("cost_cents", sa.Integer(), nullable=False),
    )
    op.create_table(
        "dishes",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False, unique=True),
        sa.Column("section", sa.String(10), nullable=False),
        sa.Column("price_cents", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
    )
    op.create_table(
        "dish_lines",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("dish_id", sa.String(36), sa.ForeignKey("dishes.id"), nullable=False),
        sa.Column(
            "ingredient_id", sa.String(36), sa.ForeignKey("ingredients.id"), nullable=False
        ),
        sa.Column("quantity_milli", sa.Integer(), nullable=False),
        sa.UniqueConstraint("dish_id", "ingredient_id", name="uq_dish_ingredient"),
    )
    op.create_index("ix_dish_lines_dish_id", "dish_lines", ["dish_id"])
    op.create_index("ix_dish_lines_ingredient_id", "dish_lines", ["ingredient_id"])


def downgrade() -> None:
    op.drop_table("dish_lines")
    op.drop_table("dishes")
    op.drop_table("ingredients")
