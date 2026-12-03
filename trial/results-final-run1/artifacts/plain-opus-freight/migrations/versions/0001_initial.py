"""initial schema

Revision ID: 0001
Revises:
Create Date: 2026-12-03
"""

import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "trucks",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("plate", sa.String(), nullable=False, unique=True),
        sa.Column("capacity_kg", sa.Float(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
    )
    op.create_index("ix_trucks_seq", "trucks", ["seq"])
    op.create_table(
        "shipments",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("reference", sa.String(), nullable=False, unique=True),
        sa.Column("origin", sa.String(), nullable=False),
        sa.Column("destination", sa.String(), nullable=False),
        sa.Column("priority", sa.String(), nullable=False),
        sa.Column("truck_id", sa.String(), sa.ForeignKey("trucks.id"), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
    )
    op.create_index("ix_shipments_seq", "shipments", ["seq"])
    op.create_index("ix_shipments_truck_id", "shipments", ["truck_id"])
    op.create_table(
        "packages",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column(
            "shipment_id", sa.String(), sa.ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("label", sa.String(), nullable=False),
        sa.Column("weight_kg", sa.Float(), nullable=False),
        sa.Column("length_cm", sa.Float(), nullable=False),
        sa.Column("width_cm", sa.Float(), nullable=False),
        sa.Column("height_cm", sa.Float(), nullable=False),
        sa.Column("fragile", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_packages_seq", "packages", ["seq"])
    op.create_index("ix_packages_shipment_id", "packages", ["shipment_id"])


def downgrade() -> None:
    op.drop_table("packages")
    op.drop_table("shipments")
    op.drop_table("trucks")
