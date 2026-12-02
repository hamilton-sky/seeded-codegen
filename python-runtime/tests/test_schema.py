"""
Tests of server/schema.py: the migrations Alembic's autogenerate writes through it, run as the app runs them (on
server/db.py's migration connection, foreign keys off). Each test compares a MetaData shaped like the generated
server/tables/ with a database, renders the upgrade, runs it, and reads back what SQLite stored.
"""

import importlib.util
import tempfile
import textwrap
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from alembic.autogenerate import produce_migrations, render_python_code
from alembic.operations import Operations
from alembic.operations.ops import DowngradeOps, MigrationScript, UpgradeOps
from alembic.runtime.migration import MigrationContext
from sqlalchemy import (
    CheckConstraint,
    Column,
    Computed,
    Connection,
    DateTime,
    Engine,
    Float,
    ForeignKey,
    Integer,
    MetaData,
    Table,
    Text,
    exc,
    text,
)
from sqlalchemy.schema import CreateTable

from server.db import make_engine, migration_connection
from server.schema import directives

CONVENTION = {
    "ix": "%(table_name)s_%(column_0_name)s_index",
    "uq": "%(table_name)s_%(column_0_name)s_unique",
    "fk": "%(table_name)s_%(column_0_name)s_%(referred_table_name)s_id_fk",
    "pk": "%(table_name)s_pkey",
}

INT4 = "BETWEEN -2147483648 AND 2147483647"
FLOAT = "BETWEEN -1.7976931348623157e308 AND 1.7976931348623157e308"


def ratios(version: int) -> MetaData:
    """
    The Ratio table of src/fixtures/python-computed.spec.json, with n at most 60000, as each spec of the regeneration
    makes it: 0 only big = n * n; 1 a plain field c added; 2 the computed q and twice added; 3 big = n * n + 1.
    """
    metadata = MetaData(naming_convention=CONVENTION)
    big = '("n" * "n")' if version < 3 else '(("n" * "n") + 1)'
    columns: list[Column[Any]] = [
        Column("id", Text(), primary_key=True),
        Column("created_at", DateTime(), nullable=False),
        Column("a", Float(), nullable=False, server_default=text("1")),
        Column("b", Float(), nullable=False, server_default=text("1")),
        Column("n", Integer(), nullable=False, server_default=text("1")),
    ]
    if version >= 1:
        columns.append(Column("c", Float(), nullable=False, server_default=text("1")))
    if version >= 2:
        columns.append(Column("q", Float(), Computed('("a" / "b")', persisted=True), nullable=True))
    columns.append(Column("big", Integer(), Computed(big, persisted=True), nullable=True))
    if version >= 2:
        columns.append(Column("twice", Float(), Computed('(("a" * 2) + 1)', persisted=True), nullable=True))
    checks: list[CheckConstraint] = []
    if version >= 2:
        checks.append(CheckConstraint(f'("b" <> 0 OR "a" IS NULL) AND (("a" / "b") {FLOAT})', name="ratios_q_computed"))
    checks.append(CheckConstraint(f"({big} {INT4})", name="ratios_big_computed"))
    if version >= 2:
        checks.append(CheckConstraint(f'((("a" * 2) + 1) {FLOAT})', name="ratios_twice_computed"))
    checks.append(CheckConstraint('"n" <= 60000', name="ratios_n_max"))
    Table("ratios", metadata, *columns, *checks)
    return metadata


def teams(version: int) -> MetaData:
    """A parent (teams) whose child (players, ON DELETE CASCADE) has a computed column; version 1 adds a team field."""
    metadata = MetaData(naming_convention=CONVENTION)
    team_columns = [Column("id", Text(), primary_key=True), Column("name", Text(), nullable=False)]
    if version >= 1:
        team_columns.append(Column("city", Text(), nullable=True))
    Table("teams", metadata, *team_columns)
    Table(
        "players",
        metadata,
        Column("id", Text(), primary_key=True),
        Column("team_id", Text(), ForeignKey("teams.id", ondelete="CASCADE"), nullable=False),
        Column("goals", Integer(), nullable=False),
        Column("double", Integer(), Computed('("goals" * 2)', persisted=True), nullable=True),
        CheckConstraint(f'(("goals" * 2) {INT4})', name="players_double_computed"),
    )
    return metadata


@pytest.fixture
def engine() -> Iterator[Engine]:
    engine = make_engine(None)
    yield engine
    engine.dispose()


def autogenerate(connection: Connection, metadata: MetaData) -> MigrationScript:
    """What `alembic revision --autogenerate` (and `alembic check`) make of the database, through server/schema.py."""
    context = MigrationContext.configure(connection, opts={"target_metadata": metadata})
    script = produce_migrations(context, metadata)
    directives(metadata)(context, None, [script])
    return script


def run(connection: Connection, ops: UpgradeOps | DowngradeOps | None) -> str:
    """
    Renders the operations into a revision file, as `alembic revision --autogenerate` writes it, and runs its upgrade
    on the connection as Alembic does: the module imported, ``op`` bound to the connection. Returns the rendered code.
    """
    assert ops is not None
    # The first line comes unindented: the revision template puts it after its own indent.
    code = textwrap.dedent("    " + render_python_code(ops))
    source = f"import sqlalchemy as sa\nfrom alembic import op\n\n\ndef upgrade() -> None:\n{textwrap.indent(code, '    ')}\n"
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "revision.py"
        path.write_text(source)
        spec = importlib.util.spec_from_file_location("revision", path)
        assert spec is not None and spec.loader is not None
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        with Operations.context(MigrationContext.configure(connection)):
            module.upgrade()
    return code


def migrate(engine: Engine, metadata: MetaData) -> MigrationScript:
    """Autogenerates against the database and runs the upgrade, on the app's migration connection."""
    with migration_connection(engine) as connection:
        script = autogenerate(connection, metadata)
        run(connection, script.upgrade_ops)
    return script


def stored(engine: Engine, name: str) -> str:
    """The CREATE TABLE statement SQLite holds for a table."""
    with engine.connect() as connection:
        sql = connection.execute(
            text("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = :n"), {"n": name}
        ).scalar_one()
    return str(sql)


def fresh(metadata: MetaData, name: str, engine: Engine) -> str:
    """The CREATE TABLE statement of the table, as SQLAlchemy writes it for SQLite: what a fresh build stores."""
    return str(CreateTable(metadata.tables[name]).compile(dialect=engine.dialect)).strip()


def rows(engine: Engine, sql: str) -> list[dict[str, object]]:
    with engine.connect() as connection:
        return [dict(r._mapping) for r in connection.execute(text(sql))]


def seed(engine: Engine) -> None:
    with engine.begin() as connection:
        connection.execute(
            text("INSERT INTO ratios (id, created_at, a, b, n) VALUES ('kept', '2030-01-01 00:00:00', 2, 4, 3)")
        )


def test_a_new_table_is_its_exact_ddl_with_the_computed_checks_first(engine: Engine) -> None:
    """The CREATE TABLE a fresh build stores lists the CHECKs in the table module's order, the computed ones first."""
    metadata = ratios(0)
    migrate(engine, metadata)
    sql = stored(engine, "ratios")
    assert sql == fresh(metadata, "ratios", engine)
    assert sql.index("ratios_big_computed") < sql.index("ratios_n_max")


def test_a_row_breaking_both_checks_is_refused_by_the_computed_one(engine: Engine) -> None:
    """Postgres works the generated column out before it checks the row: its data exception is what the caller sees."""
    migrate(engine, ratios(0))
    with pytest.raises(exc.IntegrityError) as raised, engine.begin() as connection:
        connection.execute(text("INSERT INTO ratios (id, created_at, n) VALUES ('x', '2030-01-01 00:00:00', 70000)"))
    assert str(raised.value.orig) == "CHECK constraint failed: ratios_big_computed"


def test_a_database_that_matches_needs_no_revision(engine: Engine) -> None:
    """`alembic check` after the upgrade: nothing to do, so the gate writes no new revision."""
    metadata = ratios(2)
    migrate(engine, metadata)
    with migration_connection(engine) as connection:
        script = autogenerate(connection, metadata)
    assert script.upgrade_ops is not None
    assert script.upgrade_ops.as_diffs() == []


@pytest.mark.parametrize(
    ("before", "after", "want"),
    [
        (0, 1, {"a": 2.0, "b": 4.0, "n": 3, "c": 1.0, "big": 9}),
        (1, 2, {"a": 2.0, "b": 4.0, "n": 3, "c": 1.0, "q": 0.5, "big": 9, "twice": 5.0}),
        (2, 3, {"a": 2.0, "b": 4.0, "n": 3, "c": 1.0, "q": 0.5, "big": 10, "twice": 5.0}),
        (0, 3, {"a": 2.0, "b": 4.0, "n": 3, "c": 1.0, "q": 0.5, "big": 10, "twice": 5.0}),
    ],
    ids=["a plain field added", "computed fields added", "a formula changed", "all at once"],
)
def test_a_changed_table_is_rebuilt_keeping_its_rows(
    engine: Engine, before: int, after: int, want: dict[str, object]
) -> None:
    """The regenerated table is exactly a fresh build's (columns, expressions, CHECKs); its rows are kept, worked out anew."""
    migrate(engine, ratios(before))
    seed(engine)
    script = migrate(engine, ratios(after))
    assert script.upgrade_ops is not None
    assert [d[0] for d in script.upgrade_ops.as_diffs()] == ["rebuild_table"]
    assert stored(engine, "ratios") == fresh(ratios(after), "ratios", engine)
    [row] = rows(engine, "SELECT * FROM ratios")
    assert {k: v for k, v in row.items() if k not in ("id", "created_at")} == want
    assert row["id"] == "kept"
    with migration_connection(engine) as connection:
        again = autogenerate(connection, ratios(after))
    assert again.upgrade_ops is not None
    assert again.upgrade_ops.as_diffs() == []


def test_the_downgrade_rebuilds_the_table_as_it_was(engine: Engine) -> None:
    migrate(engine, ratios(1))
    seed(engine)
    before = stored(engine, "ratios")
    script = migrate(engine, ratios(3))
    assert script.downgrade_ops is not None
    with migration_connection(engine) as connection:
        run(connection, script.downgrade_ops)
    assert stored(engine, "ratios") == before
    [row] = rows(engine, "SELECT id, big FROM ratios")
    assert row == {"id": "kept", "big": 9}


def test_a_rebuilt_parent_keeps_its_childrens_rows(engine: Engine) -> None:
    """Foreign keys are off while the app migrates: dropping the old parent table cascades into nothing."""
    migrate(engine, teams(0))
    with engine.begin() as connection:
        connection.execute(text("INSERT INTO teams (id, name) VALUES ('t', 'Reds')"))
        connection.execute(text("INSERT INTO players (id, team_id, goals) VALUES ('p', 't', 4)"))
    migrate(engine, teams(1))
    assert stored(engine, "teams") == fresh(teams(1), "teams", engine)
    assert rows(engine, "SELECT id, team_id, goals, double FROM players") == [
        {"id": "p", "team_id": "t", "goals": 4, "double": 8}
    ]
    assert rows(engine, "SELECT id, name, city FROM teams") == [{"id": "t", "name": "Reds", "city": None}]
