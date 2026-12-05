"""Vans and readings.

Revision ID: 0001
Revises:
Create Date: 2026-12-04

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "vans",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("plate", sa.Text(), nullable=False, unique=True),
        sa.Column("make", sa.Text(), nullable=False),
        sa.Column("fuel", sa.Text(), nullable=False),
        sa.Column("tank_litres", sa.Integer(), nullable=True),
    )
    op.create_table(
        "readings",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("van_id", sa.Text(), sa.ForeignKey("vans.id"), nullable=False),
        sa.Column("read_at", sa.DateTime(), nullable=False),
        sa.Column("odometer_km", sa.Integer(), nullable=False),
        sa.Column("litres", sa.Float(), nullable=True),
        sa.Column("cost_cents", sa.Integer(), nullable=True),
        sa.Column("driver", sa.Text(), nullable=False),
    )
    op.create_index("ix_readings_van_read_at", "readings", ["van_id", "read_at"])


def downgrade() -> None:
    op.drop_index("ix_readings_van_read_at", table_name="readings")
    op.drop_table("readings")
    op.drop_table("vans")
