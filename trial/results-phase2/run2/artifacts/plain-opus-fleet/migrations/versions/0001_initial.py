"""initial: vans and readings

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
        "vans",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("plate", sa.String(10), nullable=False, unique=True),
        sa.Column("make", sa.String(60), nullable=False),
        sa.Column("fuel", sa.String(10), nullable=False),
        sa.Column("tank_litres", sa.Float, nullable=True),
    )
    op.create_index("ix_vans_fuel", "vans", ["fuel"])
    op.create_table(
        "readings",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("van_id", sa.String(36), sa.ForeignKey("vans.id"), nullable=False),
        sa.Column("read_at", sa.DateTime, nullable=False),
        sa.Column("odometer_km", sa.Integer, nullable=False),
        sa.Column("litres", sa.Float, nullable=True),
        sa.Column("cost_cents", sa.Integer, nullable=True),
        sa.Column("driver", sa.String(80), nullable=False),
    )
    op.create_index("ix_readings_van_id", "readings", ["van_id"])
    op.create_index("ix_readings_read_at", "readings", ["read_at"])
    op.create_index("ix_readings_driver", "readings", ["driver"])


def downgrade() -> None:
    op.drop_table("readings")
    op.drop_table("vans")
