"""Initial schema: vans and their readings."""

import sqlalchemy as sa
from alembic import op

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "vans",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("plate", sa.String(), nullable=False),
        sa.Column("make", sa.String(), nullable=False),
        sa.Column("fuel", sa.String(), nullable=False),
        sa.Column("tank_litres", sa.Integer(), nullable=True),
        sa.UniqueConstraint("plate", name="uq_vans_plate"),
    )
    op.create_table(
        "readings",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("van_id", sa.String(), sa.ForeignKey("vans.id"), nullable=False),
        sa.Column("read_at", sa.String(), nullable=False),
        sa.Column("odometer_km", sa.Integer(), nullable=False),
        sa.Column("litres_milli", sa.Integer(), nullable=True),
        sa.Column("cost_cents", sa.Integer(), nullable=True),
        sa.Column("driver", sa.String(), nullable=False),
    )
    op.create_index("ix_readings_van_id", "readings", ["van_id"])
    op.create_index("ix_readings_read_at", "readings", ["read_at"])


def downgrade() -> None:
    op.drop_index("ix_readings_read_at", table_name="readings")
    op.drop_index("ix_readings_van_id", table_name="readings")
    op.drop_table("readings")
    op.drop_table("vans")
