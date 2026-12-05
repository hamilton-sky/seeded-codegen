"""
The audit log: one row per create, update, delete, transition, action or counter of an audited resource, written in the
same transaction as the change. Append-only: the triggers in ``metadata.info["after_migrate"]`` (server/tables/__init__.py) make the database refuse UPDATE and DELETE on it. Copied as is
into a generated Python app (server/tables/audit.py) only when the spec says ``audit``: the counterpart of the
TypeScript app's src/db/audit-schema.ts, with the same table and column names.
"""

import sqlalchemy as sa

from server.tables import metadata, new_id, now

audit_log = sa.Table(
    "codegen_audit_log",
    metadata,
    # Insertion order (the clock alone cannot order two entries of one request).
    sa.Column("seq", sa.Integer(), primary_key=True, autoincrement=True),
    sa.Column("id", sa.Text(), nullable=False, unique=True, default=new_id),
    sa.Column("at", sa.DateTime(), nullable=False, default=now),
    # The user who did it; "system" for a job; null when nobody was signed in.
    sa.Column("actor_id", sa.Text(), nullable=True),
    # Their role at that moment (in the open workspace, when the app has workspaces).
    sa.Column("actor_role", sa.Text(), nullable=True),
    sa.Column("workspace_id", sa.Text(), nullable=True),
    # The resource's name, e.g. "Order".
    sa.Column("resource", sa.Text(), nullable=False),
    sa.Column("row_id", sa.Text(), nullable=False),
    # create, update, delete, or the name of the transition, action or counter.
    sa.Column("action", sa.Text(), nullable=False),
    # The names of the fields that differ between before and after.
    sa.Column("changed", sa.JSON(), nullable=False),
    # The row before (every field on delete; only the changed fields on an update; null on create).
    sa.Column("before", sa.JSON(none_as_null=True), nullable=True),
    # The row after (every field on create; only the changed fields on an update; null on delete).
    sa.Column("after", sa.JSON(none_as_null=True), nullable=True),
    sa.Index("codegen_audit_log_row", "resource", "row_id"),
)
