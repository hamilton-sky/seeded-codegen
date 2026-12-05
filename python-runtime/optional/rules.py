"""What the generated routers share for the rules that look at other rows: no overlap, capacity and monotonic rules are
checked after a write, inside its transaction, and a raise undoes the write; the archive filter of a list; and the
human record numbers.

Copied as is into a generated Python app (server/rules.py) only when a resource uses one of them: the counterpart of the
TypeScript app's src/server/rules.ts and numbers.ts. Every request of the app runs inside one process-wide lock
(server/db.py), so two requests at once cannot both pass a check: no scope lock is needed here.
"""

import datetime
import importlib
import re
from collections.abc import Sequence
from typing import Any, Literal, NamedTuple

import sqlalchemy as sa
from sqlalchemy.dialects import sqlite
from starlette.datastructures import QueryParams

from server.http import HttpError
from server.listing import js_string

Condition = sa.ColumnElement[Any]


def text(value: object) -> str:
    """A value as the TypeScript app writes it in a message: 20, not 20.0."""
    if isinstance(value, float):
        return js_string(value)
    return str(value)


def fill(message: str, *, max: object = None, total: object = None, previous: object = None, nxt: object = None) -> str:
    """``{max}``, ``{total}``, ``{previous}`` and ``{next}`` in a message, filled in."""
    values = {"max": max, "total": total, "previous": previous, "next": nxt}
    return re.sub(r"\{(max|total|previous|next)\}", lambda m: "" if values[m.group(1)] is None else text(values[m.group(1)]), message)


def _own_workspace(table: sa.Table, values: Any) -> list[Condition]:
    """In an app with workspaces, a rule looks only at the rows of the row's own workspace; elsewhere, at every row."""
    return [table.c["workspace_id"] == values["workspace_id"]] if "workspace_id" in table.c else []


def _matches(conn: sa.Connection, table: sa.Table, row_id: object, where: Condition | None) -> bool:
    """Whether row ``row_id`` matches ``where``: a rule with a condition applies only to the rows that match it."""
    if where is None:
        return True
    return conn.execute(sa.select(table.c["id"]).where(table.c["id"] == row_id, where).limit(1)).first() is not None


# ---- no overlap ----


def overlap_found(
    conn: sa.Connection, table: sa.Table, row: sa.Row[Any], *, start: str, end: str, per: Sequence[str], where: Condition | None
) -> bool:
    """
    Whether another row in the same scope has an interval that overlaps this row's ``[start, end)``. A row that does not
    match ``where``, or has no interval, overlaps nothing.
    """
    values = row._mapping
    begin, finish = values[start], values[end]
    if begin is None or finish is None or not _matches(conn, table, values["id"], where):
        return False
    c = table.c
    conds = [c["id"] != values["id"], *_own_workspace(table, values), *(c[name] == values[name] for name in per), c[start] < finish, c[end] > begin]
    if where is not None:
        conds.append(where)
    return conn.execute(sa.select(c["id"]).where(*conds).limit(1)).first() is not None


# ---- capacity ----


class ParentLimit(NamedTuple):
    """A limit held by the parent row: its table and the column with the number."""

    table: sa.Table
    column: str


class Break(NamedTuple):
    """A limit that a write went over, and what the rows add up to."""

    max: float
    total: float


def capacity_break(
    conn: sa.Connection,
    table: sa.Table,
    row: sa.Row[Any],
    *,
    per: str,
    mode: Literal["count", "sum", "each"],
    field: str | None,
    where: Condition | None,
    limit: float | ParentLimit,
) -> Break | None:
    """The limit and the total when the rows with this row's ``per`` value are over it, else None. A parent without a limit allows any."""
    values = row._mapping
    if not _matches(conn, table, values["id"], where):
        return None
    if isinstance(limit, ParentLimit):
        found = conn.execute(
            sa.select(limit.table.c[limit.column]).where(limit.table.c["id"] == values[per])
        ).scalar_one_or_none()
        if found is None:
            return None
        top: float = found
    else:
        top = limit
    if mode == "each":
        assert field is not None
        own = values[field]
        return Break(top, own) if own is not None and own > top else None
    c = table.c
    total_expr: sa.ColumnElement[Any] = sa.func.coalesce(sa.func.sum(c[field]), 0) if mode == "sum" and field else sa.func.count()
    conds = [c[per] == values[per], *_own_workspace(table, values)]
    if where is not None:
        conds.append(where)
    total = conn.execute(sa.select(total_expr).where(*conds)).scalar_one()
    return Break(top, total) if total > top else None


# ---- monotonic ----


class Neighbour(NamedTuple):
    """The other row a value does not fit beside: ``low`` (an earlier row has a higher value) or ``high`` (a later one a lower)."""

    side: Literal["low", "high"]
    other: Any


def monotonic_break(
    conn: sa.Connection, table: sa.Table, row: sa.Row[Any], *, field: str, by: str, per: Sequence[str], strict: bool
) -> Neighbour | None:
    """The other row this row's value does not fit beside. Rows are ordered by ``by``; an equal ``by`` counts as earlier."""
    values = row._mapping
    value, order = values[field], values[by]
    if value is None or order is None:
        return None
    c = table.c
    scope = [c["id"] != values["id"], c[field].is_not(None), *_own_workspace(table, values), *(c[name] == values[name] for name in per)]
    before = conn.execute(
        sa.select(c[field])
        .where(*scope, c[by] <= order, c[field] >= value if strict else c[field] > value)
        .order_by(c[field].desc())
        .limit(1)
    ).first()
    if before is not None:
        return Neighbour("low", before[0])
    after = conn.execute(
        sa.select(c[field])
        .where(*scope, c[by] > order, c[field] <= value if strict else c[field] < value)
        .order_by(c[field].asc())
        .limit(1)
    ).first()
    return Neighbour("high", after[0]) if after is not None else None


# ---- lists ----


def archived_where(query: QueryParams, column: sa.ColumnElement[Any], message: str) -> Condition | None:
    """``?archived=`` on a list: ``false`` (the default) hides archived rows, ``true`` lists only them, ``all`` lists both."""
    values = query.getlist("archived")
    value = values[0] if values else None
    if value is None or value == "false":
        return column.is_(None)
    if value == "true":
        return column.is_not(None)
    if value == "all":
        return None
    raise HttpError(400, message, "archived")


def me_query(query: QueryParams, user: Any, fields: Sequence[str]) -> QueryParams:
    """The query with ``me`` replaced by the signed-in user's id in each of ``fields``: ``?assigneeId=me``."""
    items = list(query.multi_items())
    for name in fields:
        at = next((i for i, (key, _) in enumerate(items) if key == name), None)
        if at is None or items[at][1] != "me":
            continue
        if user is None:
            raise HttpError(401, "Sign in to list your own rows", name)
        items[at] = (name, user.id)
    return QueryParams(items)


# ---- record numbers ----


def format_number(pattern: str, n: int, year: int) -> str:
    """A pattern with its tokens filled in: ``{YYYY}`` and ``{YY}`` are the year, a run of ``N`` the counter, padded with zeros."""

    def token(m: re.Match[str]) -> str:
        t = m.group(1)
        if t == "YYYY":
            return str(year).zfill(4)
        if t == "YY":
            return str(year % 100).zfill(2)
        return str(n).zfill(len(t))

    return re.sub(r"\{(YYYY|YY|N+)\}", token, pattern)


def record_number(conn: sa.Connection, key: str, pattern: str, yearly: bool) -> str:
    """The next record number for ``key``: the counter starts at 1, and with ``yearly`` again in each (UTC) year."""
    # Only an app with a `number` rule has this table module, so it is not imported where the rules runtime is.
    number_sequences = importlib.import_module("server.tables.number_sequences")
    year = datetime.datetime.now(datetime.UTC).year
    table = number_sequences.number_sequences
    insert = sqlite.insert(table).values(key=f"{key}:{year}" if yearly else key, value=1)
    upsert = insert.on_conflict_do_update(index_elements=[table.c["key"]], set_={"value": table.c["value"] + 1}).returning(
        table.c["value"]
    )
    return format_number(pattern, int(conn.execute(upsert).scalar_one()), year)
