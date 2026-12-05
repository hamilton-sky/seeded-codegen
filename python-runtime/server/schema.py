"""
How Alembic's autogenerate writes this app's migrations. Copied as is into every generated Python app
(server/schema.py); migrations/env.py passes ``directives(metadata)`` as ``process_revision_directives``, so the gate's
``alembic check`` and ``alembic revision --autogenerate`` both see what this module decides.

SQLite can ALTER little, and nothing at all of a stored generated column or a CHECK: Alembic's batch mode copies a
generated column with INSERT ... SELECT (which SQLite refuses), and its comparison never looks at a CHECK or a
generated column's expression. So the CREATE TABLE statement SQLite stores is the measure. Each table of the MetaData
is written as SQLAlchemy's exact DDL for it (its CHECKs in the table module's order), and a table whose stored
statement differs from that DDL in any way is rebuilt from the new DDL: its rows are copied aside, the table is dropped
and created anew, and the columns both versions hold that are not generated are copied back, so the database computes
every generated column again and checks every row against the new CHECKs. The app migrates with foreign keys off
(server/db.py migration_connection), so dropping a parent table cascades into nothing, and every foreign key is
checked before the migration commits. A table no longer in the MetaData is dropped as Alembic drops it.

Alembic cannot tell a rename from a drop and an add, so the generator says what it knows (``migrations/hints.py``,
written from the migration plan): a column renamed (``RENAMES``), a table renamed (``TABLE_RENAMES``) and a new column
filled from an old one (``BACKFILLS``). A rebuilt table copies a renamed column under its new name, and fills a
backfilled one while the rows are copied. The hints describe the pending change only: the next build writes them empty.
"""

from collections.abc import Callable, Sequence
from typing import Any

from alembic.autogenerate import renderers
from alembic.autogenerate.api import AutogenContext
from alembic.operations import MigrateOperation, ops
from alembic.runtime.migration import MigrationContext
from sqlalchemy import Connection, MetaData, Table
from sqlalchemy.schema import CreateIndex, CreateTable


def _quote(connection: Connection, name: str) -> str:
    return connection.dialect.identifier_preparer.quote(name)


def ddl(table: Table, connection: Connection) -> list[str]:
    """The statements that create ``table`` as the MetaData defines it: CREATE TABLE, then each CREATE INDEX."""
    dialect = connection.dialect
    indexes = sorted(table.indexes, key=lambda i: str(i.name))
    return [
        str(CreateTable(table).compile(dialect=dialect)).strip(),
        *(str(CreateIndex(i).compile(dialect=dialect)).strip() for i in indexes),
    ]


def stored(connection: Connection, name: str) -> list[str]:
    """The statements SQLite holds for a table: its CREATE TABLE, then each CREATE INDEX (by name)."""
    found = connection.exec_driver_sql(
        "SELECT type, sql FROM sqlite_master WHERE tbl_name = ? AND sql IS NOT NULL ORDER BY type = 'index', name",
        (name,),
    ).all()
    return [str(sql) for _, sql in found]


def _plain_columns(connection: Connection, name: str) -> list[str]:
    """The columns of a stored table that are not generated (``table_xinfo``'s hidden is 2 or 3 for generated ones)."""
    quoted = _quote(connection, name)
    return [
        str(row[1]) for row in connection.exec_driver_sql(f"PRAGMA table_xinfo({quoted})").all() if row[6] not in (2, 3)
    ]


class CreateTableDDL(MigrateOperation):
    """A new table, created by its exact DDL."""

    def __init__(self, table_name: str, statements: Sequence[str]) -> None:
        self.table_name = table_name
        self.statements = list(statements)

    def reverse(self) -> MigrateOperation:
        return ops.DropTableOp(self.table_name)

    def to_diff_tuple(self) -> tuple[Any, ...]:
        return ("add_table", self.table_name)


class RebuildTable(MigrateOperation):
    """
    A table rebuilt from new statements, its rows kept: ``columns`` are copied back, each from the expression in
    ``selects`` (its own name unless the column was renamed or is filled from another). ``old_name`` is the table's
    name before, when it was renamed.
    """

    def __init__(
        self,
        table_name: str,
        statements: Sequence[str],
        previous: Sequence[str],
        columns: Sequence[str],
        selects: Sequence[str] | None = None,
        old_name: str | None = None,
    ) -> None:
        self.table_name = table_name
        self.statements = list(statements)
        self.previous = list(previous)
        self.columns = list(columns)
        self.selects = list(selects) if selects is not None else [_ident(c) for c in columns]
        self.old_name = old_name or table_name

    def reverse(self) -> MigrateOperation:
        # Back again: a column copied from another column of the old table goes back to it; a filled one has no old home.
        columns: list[str] = []
        selects: list[str] = []
        for column, expr in zip(self.columns, self.selects, strict=True):
            if expr.startswith('"') and expr.endswith('"'):
                columns.append(expr[1:-1].replace('""', '"'))
                selects.append(_ident(column))
        return RebuildTable(self.old_name, self.previous, self.statements, columns, selects, self.table_name)

    def to_diff_tuple(self) -> tuple[Any, ...]:
        return ("rebuild_table", self.table_name)


def _ident(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _execute(sql: str) -> str:
    return f"op.execute({sql!r})"


@renderers.dispatch_for(CreateTableDDL)
def _render_create(_context: AutogenContext, op: CreateTableDDL) -> list[str]:
    return [f"# {op.table_name}: created as server/tables/ defines it", *(_execute(s) for s in op.statements)]


@renderers.dispatch_for(RebuildTable)
def _render_rebuild(_context: AutogenContext, op: RebuildTable) -> list[str]:
    def q(name: str) -> str:
        return '"' + name.replace('"', '""') + '"'

    table = q(op.table_name)
    before = q(op.old_name)
    aside = q(f"_rebuild_{op.table_name}")
    columns = ", ".join(q(c) for c in op.columns)
    selects = ", ".join(f"{expr} AS {q(c)}" for expr, c in zip(op.selects, op.columns, strict=True))
    renamed = f" (it was {op.old_name})" if op.old_name != op.table_name else ""
    return [
        f"# {op.table_name}{renamed}: rebuilt from the statements below, its rows kept (generated columns worked out anew)",
        _execute(f"CREATE TABLE {aside} AS SELECT {selects} FROM {before}"),
        _execute(f"DROP TABLE {before}"),
        *(_execute(s) for s in op.statements),
        _execute(f"INSERT INTO {table} ({columns}) SELECT {columns} FROM {aside}"),
        _execute(f"DROP TABLE {aside}"),
    ]


class Hints:
    """What the generator knows of the pending change (migrations/hints.py): the renames and the backfills."""

    def __init__(
        self,
        renames: dict[str, dict[str, str]] | None = None,
        table_renames: dict[str, str] | None = None,
        backfills: dict[str, dict[str, str]] | None = None,
    ) -> None:
        self.renames = renames or {}
        self.table_renames = table_renames or {}
        self.backfills = backfills or {}


def plan(
    autogenerated: Sequence[MigrateOperation], metadata: MetaData, connection: Connection, hints: Hints | None = None
) -> list[MigrateOperation]:
    """
    The operations of a revision: Alembic's, except that a new table of the MetaData is created by its DDL, Alembic's
    changes to an existing one are dropped, and each existing table whose stored statements differ from its DDL is
    rebuilt (parents before children). A renamed table is rebuilt from the old one, and a renamed or backfilled column
    is copied as the hints say.
    """
    known = hints or Hints()
    existing = {
        str(n) for n in connection.exec_driver_sql("SELECT name FROM sqlite_master WHERE type = 'table'").scalars()
    }
    # A table renamed is neither created nor dropped: it is rebuilt from the table it was.
    moved = {new: old for new, old in known.table_renames.items() if new in metadata.tables and old in existing}
    gone = set(moved.values())
    out: list[MigrateOperation] = []
    for op in autogenerated:
        name = getattr(op, "table_name", None)
        if isinstance(op, ops.CreateTableOp) and name in moved:
            continue
        if isinstance(op, ops.DropTableOp) and name in gone:
            continue
        if isinstance(op, ops.CreateTableOp) and name in metadata.tables:
            out.append(CreateTableDDL(op.table_name, ddl(metadata.tables[op.table_name], connection)))
        elif isinstance(op, ops.ModifyTableOps) and name in metadata.tables:
            continue
        else:
            out.append(op)
    for table in metadata.sorted_tables:
        before = moved.get(table.name, table.name)
        if before not in existing:
            continue
        previous = stored(connection, before)
        statements = ddl(table, connection)
        renames = known.renames.get(table.name, {})
        backfills = known.backfills.get(table.name, {})
        if previous == statements and not (renames or backfills):
            continue
        kept = set(_plain_columns(connection, before))
        columns: list[str] = []
        selects: list[str] = []
        for column in table.columns:
            if column.computed is not None:
                continue
            if column.name in kept:
                columns.append(column.name)
                selects.append(_ident(column.name))
            elif renames.get(column.name) in kept:
                columns.append(column.name)
                selects.append(_ident(renames[column.name]))
            elif column.name in backfills:
                columns.append(column.name)
                selects.append(backfills[column.name])
        if previous != statements or before != table.name:
            out.append(RebuildTable(table.name, statements, previous, columns, selects, before))
    return out


def directives(
    metadata: MetaData, hints: Hints | None = None
) -> Callable[[MigrationContext, Any, list[ops.MigrationScript]], None]:
    """The ``process_revision_directives`` hook: each revision's operations become ``plan``'s, and its downgrade theirs reversed."""

    def rewrite(context: MigrationContext, _revision: Any, scripts: list[ops.MigrationScript]) -> None:
        connection = context.connection
        if connection is None:
            raise RuntimeError("autogenerate needs a database connection")
        for script in scripts:
            upgrade = script.upgrade_ops_list[-1]
            upgrade.ops = plan(upgrade.ops, metadata, connection, hints)
            script.downgrade_ops_list[-1].ops = [op.reverse() for op in reversed(upgrade.ops)]

    return rewrite
