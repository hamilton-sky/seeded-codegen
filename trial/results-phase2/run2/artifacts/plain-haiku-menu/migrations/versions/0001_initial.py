"""Initial schema: ingredients, dishes and their recipe lines."""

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
        sa.Column("unit", sa.String(8), nullable=False),
        sa.Column("cost_cents", sa.Integer(), nullable=False),
    )
    op.create_table(
        "dishes",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False, unique=True),
        sa.Column("section", sa.String(16), nullable=False),
        sa.Column("price_cents", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
    )
    op.create_table(
        "dish_lines",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("dish_id", sa.String(36), nullable=False, index=True),
        sa.Column("ingredient_id", sa.String(36), nullable=False, index=True),
        sa.Column("quantity_milli", sa.Integer(), nullable=False),
        sa.UniqueConstraint("dish_id", "ingredient_id", name="uq_dish_line_ingredient"),
    )


def downgrade() -> None:
    op.drop_table("dish_lines")
    op.drop_table("dishes")
    op.drop_table("ingredients")
