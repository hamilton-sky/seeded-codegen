"""initial schema: samples and their handling log

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-05
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0001_initial"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "samples",
        sa.Column("seq", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("id", sa.String(36), nullable=False, unique=True),
        sa.Column("number", sa.String(20), nullable=False, unique=True),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("collected_at", sa.DateTime(), nullable=False),
        sa.Column("location", sa.String(60), nullable=False),
        sa.Column("temperature", sa.Float(), nullable=False),
        sa.Column("notes", sa.String(4000), nullable=True),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("archived_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_samples_collected_at", "samples", ["collected_at"])
    op.create_table(
        "handlings",
        sa.Column("seq", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("id", sa.String(36), nullable=False, unique=True),
        sa.Column(
            "sample_id",
            sa.String(36),
            sa.ForeignKey("samples.id"),
            nullable=False,
        ),
        sa.Column("handled_by", sa.String(80), nullable=False),
        sa.Column("handled_at", sa.DateTime(), nullable=False),
        sa.Column("step", sa.String(20), nullable=False),
        sa.Column("note", sa.String(500), nullable=True),
    )
    op.create_index("ix_handlings_sample_id", "handlings", ["sample_id"])
    op.create_index("ix_handlings_handled_by", "handlings", ["handled_by"])


def downgrade() -> None:
    op.drop_index("ix_handlings_handled_by", table_name="handlings")
    op.drop_index("ix_handlings_sample_id", table_name="handlings")
    op.drop_table("handlings")
    op.drop_index("ix_samples_collected_at", table_name="samples")
    op.drop_table("samples")
