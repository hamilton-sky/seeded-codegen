"""initial schema

Revision ID: 0001
Revises:
"""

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
        sa.Column("seq", sa.Integer, nullable=False, index=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("unit", sa.String(10), nullable=False),
        sa.Column("cost_cents", sa.Integer, nullable=False),
    )
    op.create_table(
        "dishes",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("seq", sa.Integer, nullable=False, index=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("section", sa.String(20), nullable=False),
        sa.Column("price_cents", sa.Integer, nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="draft"),
    )
    op.create_table(
        "dish_lines",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("seq", sa.Integer, nullable=False, index=True),
        sa.Column(
            "dish_id",
            sa.String(36),
            sa.ForeignKey("dishes.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column(
            "ingredient_id",
            sa.String(36),
            sa.ForeignKey("ingredients.id"),
            nullable=False,
            index=True,
        ),
        sa.Column("quantity_milli", sa.Integer, nullable=False),
        sa.UniqueConstraint("dish_id", "ingredient_id", name="uq_dish_ingredient"),
    )


def downgrade() -> None:
    op.drop_table("dish_lines")
    op.drop_table("dishes")
    op.drop_table("ingredients")
