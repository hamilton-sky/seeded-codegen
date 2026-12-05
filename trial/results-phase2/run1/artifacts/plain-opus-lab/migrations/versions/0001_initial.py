"""samples and handlings

Revision ID: 0001
Revises:
Create Date: 2026-12-04
"""

import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "samples",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("number", sa.String(16), nullable=False, unique=True),
        sa.Column("year", sa.Integer, nullable=False),
        sa.Column("seq", sa.Integer, nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("collected_at", sa.DateTime, nullable=False),
        sa.Column("location", sa.String(60), nullable=False),
        sa.Column("temperature", sa.Float, nullable=False),
        sa.Column("notes", sa.Text, nullable=True),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("archived_at", sa.DateTime, nullable=True),
        sa.Column("handling_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.UniqueConstraint("year", "seq", name="uq_samples_year_seq"),
    )
    op.create_index("ix_samples_collected_at", "samples", ["collected_at"])
    op.create_table(
        "handlings",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("sample_id", sa.String(36), sa.ForeignKey("samples.id"), nullable=False),
        sa.Column("handled_by", sa.String(80), nullable=False),
        sa.Column("handled_at", sa.DateTime, nullable=False),
        sa.Column("step", sa.String(16), nullable=False),
        sa.Column("note", sa.String(500), nullable=True),
        sa.Column("position", sa.Integer, nullable=False),
    )
    op.create_index("ix_handlings_sample_id", "handlings", ["sample_id"])
    op.create_index("ix_handlings_handled_by", "handlings", ["handled_by"])


def downgrade() -> None:
    op.drop_table("handlings")
    op.drop_table("samples")
