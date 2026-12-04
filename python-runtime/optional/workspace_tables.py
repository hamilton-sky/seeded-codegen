"""
The tables of workspaces: the workspaces, who is in each and with which role, and which workspace each session has open.
Copied as is into a generated Python app (server/tables/workspaces.py) only when the spec says ``auth.workspaces``: the
counterpart of the TypeScript app's src/db/workspace-schema.ts, with the same table and column names.
"""

import sqlalchemy as sa

from server.tables import metadata, new_id, now

workspace = sa.Table(
    "auth_workspace",
    metadata,
    sa.Column("id", sa.Text(), primary_key=True, default=new_id),
    sa.Column("created_at", sa.DateTime(), nullable=False, default=now),
    sa.Column("name", sa.Text(), nullable=False),
    # The user who created it (the first admin); not a reference, so removing a user never removes a workspace.
    sa.Column("created_by", sa.Text(), nullable=True),
)

#: One person in one workspace, with the role they have there (``admin``, one of the spec's roles, or none).
membership = sa.Table(
    "auth_membership",
    metadata,
    sa.Column("id", sa.Text(), primary_key=True, default=new_id),
    sa.Column("created_at", sa.DateTime(), nullable=False, default=now),
    sa.Column("user_id", sa.Text(), sa.ForeignKey("auth_user.id", ondelete="CASCADE"), nullable=False),
    sa.Column("workspace_id", sa.Text(), sa.ForeignKey("auth_workspace.id", ondelete="CASCADE"), nullable=False),
    sa.Column("role", sa.Text(), nullable=True),
    sa.UniqueConstraint("user_id", "workspace_id", name="auth_membership_user_workspace"),
)

#: The workspace each session has open. A session without a row has the person's first workspace.
active_workspace = sa.Table(
    "auth_active_workspace",
    metadata,
    sa.Column("session_id", sa.Text(), sa.ForeignKey("auth_session.id", ondelete="CASCADE"), primary_key=True),
    sa.Column("workspace_id", sa.Text(), sa.ForeignKey("auth_workspace.id", ondelete="CASCADE"), nullable=False),
    sa.Column("updated_at", sa.DateTime(), nullable=False, default=now),
)
