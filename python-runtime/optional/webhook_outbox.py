"""
The webhook outbox: one row per event per webhook, written in the same transaction as the change it reports and sent
later by ``deliver_webhooks`` (server/events.py). Copied as is into a generated Python app (server/tables/webhook_outbox.py)
only when the spec declares webhooks: the counterpart of the TypeScript app's src/db/webhook-outbox-schema.ts, with the
same table and column names.
"""

import sqlalchemy as sa

from server.tables import metadata, new_id, now

outbox = sa.Table(
    "codegen_webhook_outbox",
    metadata,
    sa.Column("id", sa.Text(), primary_key=True, default=new_id),
    sa.Column("created_at", sa.DateTime(), nullable=False, default=now),
    #: The webhook's name in the spec.
    sa.Column("webhook", sa.Text(), nullable=False),
    #: "<Resource>.<event>".
    sa.Column("event", sa.Text(), nullable=False),
    #: The exact JSON body sent (and signed).
    sa.Column("payload", sa.Text(), nullable=False),
    #: pending, delivered or failed (gave up after the last attempt).
    sa.Column("status", sa.Text(), nullable=False, server_default="pending"),
    sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
    sa.Column("next_attempt_at", sa.DateTime(), nullable=False, default=now),
    sa.Column("last_error", sa.Text(), nullable=True),
    sa.Column("delivered_at", sa.DateTime(), nullable=True),
)
