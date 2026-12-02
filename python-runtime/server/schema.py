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
    """A table rebuilt from new statements, its rows kept: ``columns`` are copied back (both versions hold them)."""

    def __init__(
        self, table_name: str, statements: Sequence[str], previous: Sequence[str], columns: Sequence[str]
    ) -> None:
        self.table_name = table_name
        self.statements = list(statements)
        self.previous = list(previous)
        self.columns = list(columns)

    def reverse(self) -> MigrateOperation:
        return RebuildTable(self.table_name, self.previous, self.statements, self.columns)

    def to_diff_tuple(self) -> tuple[Any, ...]:
        return ("rebuild_table", self.table_name)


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
    aside = q(f"_rebuild_{op.table_name}")
    columns = ", ".join(q(c) for c in op.columns)
    return [
        f"# {op.table_name}: rebuilt as server/tables/ now defines it, its rows kept (generated columns worked out anew)",
        _execute(f"CREATE TABLE {aside} AS SELECT {columns} FROM {table}"),
        _execute(f"DROP TABLE {table}"),
        *(_execute(s) for s in op.statements),
        _execute(f"INSERT INTO {table} ({columns}) SELECT {columns} FROM {aside}"),
        _execute(f"DROP TABLE {aside}"),
    ]


def plan(
    autogenerated: Sequence[MigrateOperation], metadata: MetaData, connection: Connection
) -> list[MigrateOperation]:
    """
    The operations of a revision: Alembic's, except that a new table of the MetaData is created by its DDL, Alembic's
    changes to an existing one are dropped, and each existing table whose stored statements differ from its DDL is
    rebuilt (parents before children).
    """
    out: list[MigrateOperation] = []
    for op in autogenerated:
        name = getattr(op, "table_name", None)
        if isinstance(op, ops.CreateTableOp) and name in metadata.tables:
            out.append(CreateTableDDL(op.table_name, ddl(metadata.tables[op.table_name], connection)))
        elif isinstance(op, ops.ModifyTableOps) and name in metadata.tables:
            continue
        else:
            out.append(op)
    existing = {
        str(n) for n in connection.exec_driver_sql("SELECT name FROM sqlite_master WHERE type = 'table'").scalars()
    }
    for table in metadata.sorted_tables:
        if table.name not in existing:
            continue
        previous = stored(connection, table.name)
        statements = ddl(table, connection)
        if previous != statements:
            kept = set(_plain_columns(connection, table.name))
            columns = [c.name for c in table.columns if c.computed is None and c.name in kept]
            out.append(RebuildTable(table.name, statements, previous, columns))
    return out


def directives(metadata: MetaData) -> Callable[[MigrationContext, Any, list[ops.MigrationScript]], None]:
    """The ``process_revision_directives`` hook: each revision's operations become ``plan``'s, and its downgrade theirs reversed."""

    def rewrite(context: MigrationContext, _revision: Any, scripts: list[ops.MigrationScript]) -> None:
        connection = context.connection
        if connection is None:
            raise RuntimeError("autogenerate needs a database connection")
        for script in scripts:
            upgrade = script.upgrade_ops_list[-1]
            upgrade.ops = plan(upgrade.ops, metadata, connection)
            script.downgrade_ops_list[-1].ops = [op.reverse() for op in reversed(upgrade.ops)]

    return rewrite
