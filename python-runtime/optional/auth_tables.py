"""
The tables sign-in keeps people in: users, their sessions, the accounts that let them in (a password, or Google) and the
short-lived verifications a Google round trip needs. Copied as is into a generated Python app (server/tables/auth.py)
only when the spec says ``auth.providers``: the counterpart of the TypeScript app's src/db/auth-schema.ts, with the same
table and column names. ``role`` is the app's own column: the role a person has (see ``auth.roles``).
"""

import sqlalchemy as sa

from server.tables import metadata, now

user = sa.Table(
    "auth_user",
    metadata,
    sa.Column("id", sa.Text(), primary_key=True),
    sa.Column("name", sa.Text(), nullable=False),
    sa.Column("email", sa.Text(), nullable=False, unique=True),
    sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.text("0")),
    sa.Column("image", sa.Text(), nullable=True),
    sa.Column("role", sa.Text(), nullable=True),
    sa.Column("created_at", sa.DateTime(), nullable=False, default=now),
    sa.Column("updated_at", sa.DateTime(), nullable=False, default=now),
)

session = sa.Table(
    "auth_session",
    metadata,
    sa.Column("id", sa.Text(), primary_key=True),
    sa.Column("expires_at", sa.DateTime(), nullable=False),
    sa.Column("token", sa.Text(), nullable=False, unique=True),
    sa.Column("created_at", sa.DateTime(), nullable=False, default=now),
    sa.Column("updated_at", sa.DateTime(), nullable=False, default=now),
    sa.Column("ip_address", sa.Text(), nullable=True),
    sa.Column("user_agent", sa.Text(), nullable=True),
    sa.Column("user_id", sa.Text(), sa.ForeignKey("auth_user.id", ondelete="CASCADE"), nullable=False, index=True),
)

account = sa.Table(
    "auth_account",
    metadata,
    sa.Column("id", sa.Text(), primary_key=True),
    sa.Column("account_id", sa.Text(), nullable=False),
    sa.Column("provider_id", sa.Text(), nullable=False),
    sa.Column("user_id", sa.Text(), sa.ForeignKey("auth_user.id", ondelete="CASCADE"), nullable=False, index=True),
    sa.Column("access_token", sa.Text(), nullable=True),
    sa.Column("refresh_token", sa.Text(), nullable=True),
    sa.Column("id_token", sa.Text(), nullable=True),
    sa.Column("access_token_expires_at", sa.DateTime(), nullable=True),
    sa.Column("refresh_token_expires_at", sa.DateTime(), nullable=True),
    sa.Column("scope", sa.Text(), nullable=True),
    sa.Column("password", sa.Text(), nullable=True),
    sa.Column("created_at", sa.DateTime(), nullable=False, default=now),
    sa.Column("updated_at", sa.DateTime(), nullable=False, default=now),
    sa.UniqueConstraint("provider_id", "account_id"),
)

verification = sa.Table(
    "auth_verification",
    metadata,
    sa.Column("id", sa.Text(), primary_key=True),
    sa.Column("identifier", sa.Text(), nullable=False, index=True),
    sa.Column("value", sa.Text(), nullable=False),
    sa.Column("expires_at", sa.DateTime(), nullable=False),
    sa.Column("created_at", sa.DateTime(), nullable=False, default=now),
    sa.Column("updated_at", sa.DateTime(), nullable=False, default=now),
)
