"""samples and handlings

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
        "samples",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("number", sa.String(20), nullable=False, unique=True),
        sa.Column("year", sa.Integer, nullable=False, index=True),
        sa.Column("seq", sa.Integer, nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("collected_at", sa.DateTime, nullable=False, index=True),
        sa.Column("location", sa.String(60), nullable=False),
        sa.Column("temperature", sa.Float, nullable=False),
        sa.Column("notes", sa.Text, nullable=True),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("archived_at", sa.DateTime, nullable=True),
        sa.Column("handling_count", sa.Integer, nullable=False),
    )
    op.create_table(
        "handlings",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("seq", sa.Integer, nullable=False, index=True),
        sa.Column("sample_id", sa.String(36), sa.ForeignKey("samples.id"), nullable=False, index=True),
        sa.Column("handled_by", sa.String(80), nullable=False, index=True),
        sa.Column("handled_at", sa.DateTime, nullable=False),
        sa.Column("step", sa.String(20), nullable=False),
        sa.Column("note", sa.String(500), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("handlings")
    op.drop_table("samples")
