"""Initial schema: samples, their handling log, and the yearly sample-number counters."""

import sqlalchemy as sa
from alembic import op

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "samples",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("number", sa.String(16), nullable=False, unique=True),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("collected_at", sa.DateTime(), nullable=False),
        sa.Column("location", sa.String(60), nullable=False),
        sa.Column("temperature", sa.Float(), nullable=False),
        sa.Column("notes", sa.String(4000), nullable=True),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("archived_at", sa.DateTime(), nullable=True),
    )
    op.create_table(
        "sample_counters",
        sa.Column("year", sa.Integer(), primary_key=True),
        sa.Column("last_number", sa.Integer(), nullable=False),
    )
    op.create_table(
        "handlings",
        sa.Column("seq", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("id", sa.String(36), nullable=False, unique=True),
        sa.Column("sample_id", sa.String(36), sa.ForeignKey("samples.id"), nullable=False),
        sa.Column("handled_by", sa.String(80), nullable=False),
        sa.Column("handled_at", sa.DateTime(), nullable=False),
        sa.Column("step", sa.String(16), nullable=False),
        sa.Column("note", sa.String(500), nullable=True),
    )
    op.create_index("ix_handlings_sample_id", "handlings", ["sample_id"])
    op.create_index("ix_handlings_handled_at", "handlings", ["handled_at"])


def downgrade() -> None:
    op.drop_index("ix_handlings_handled_at", table_name="handlings")
    op.drop_index("ix_handlings_sample_id", table_name="handlings")
    op.drop_table("handlings")
    op.drop_table("sample_counters")
    op.drop_table("samples")
