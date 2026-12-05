"""initial schema: samples, their handling log, and the per-year number counter

Revision ID: 0001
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
        "samples",
        sa.Column("seq", sa.Integer(), primary_key=True),
        sa.Column("id", sa.String(36), nullable=False, unique=True),
        sa.Column("number", sa.String(20), nullable=False, unique=True),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("collected_at", sa.DateTime(), nullable=False),
        sa.Column("location", sa.String(60), nullable=False),
        sa.Column("temperature", sa.Float(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("archived_at", sa.DateTime(), nullable=True),
    )
    op.create_table(
        "handlings",
        sa.Column("seq", sa.Integer(), primary_key=True),
        sa.Column("id", sa.String(36), nullable=False, unique=True),
        sa.Column("sample_id", sa.String(36), nullable=False),
        sa.Column("handled_by", sa.String(80), nullable=False),
        sa.Column("handled_at", sa.DateTime(), nullable=False),
        sa.Column("step", sa.String(20), nullable=False),
        sa.Column("note", sa.String(500), nullable=True),
        sa.ForeignKeyConstraint(["sample_id"], ["samples.id"]),
    )
    op.create_index("ix_handlings_sample_id", "handlings", ["sample_id"])
    op.create_index("ix_handlings_handled_by", "handlings", ["handled_by"])
    op.create_table(
        "sample_counters",
        sa.Column("year", sa.Integer(), primary_key=True),
        sa.Column("last", sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("sample_counters")
    op.drop_index("ix_handlings_handled_by", table_name="handlings")
    op.drop_index("ix_handlings_sample_id", table_name="handlings")
    op.drop_table("handlings")
    op.drop_table("samples")
