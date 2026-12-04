"""
Tests of the value rules of the Phase 2 kinds (python-runtime/optional/kinds.py), which a generated app has as server/kinds.py.
The same cases are in src/model/runtime-kinds.test.ts for the TypeScript twin, backend-runtime/optional/kinds.ts.
Run from python-runtime/ with any generated app's venv: ``<app>/.venv/bin/python -m pytest -p no:cacheprovider tests``.
"""

import importlib.util
import sys
from pathlib import Path
from types import ModuleType

import pytest
import sqlalchemy as sa

import server.http  # noqa: F401  (kinds.py imports it)


def load() -> ModuleType:
    path = Path(__file__).resolve().parents[1] / "optional" / "kinds.py"
    spec = importlib.util.spec_from_file_location("server.kinds", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["server.kinds"] = module
    spec.loader.exec_module(module)
    return module


kinds = load()


@pytest.mark.parametrize(
    ("text", "stored"),
    [
        ("2031-04-10T09:30:00Z", "2031-04-10T09:30:00.000Z"),
        ("2031-04-10T11:30:00+02:00", "2031-04-10T09:30:00.000Z"),
        ("2031-04-10T09:30Z", "2031-04-10T09:30:00.000Z"),
        ("2031-04-10T09:30:00.1239Z", "2031-04-10T09:30:00.123Z"),
        ("2031-04-10T00:30:00+01:00", "2031-04-09T23:30:00.000Z"),
        ("2032-02-29T12:00:00Z", "2032-02-29T12:00:00.000Z"),
    ],
)
def test_a_datetime_is_stored_in_utc(text: str, stored: str) -> None:
    assert kinds.datetime_problem(text) is None
    assert kinds.normalize_datetime(text) == stored


@pytest.mark.parametrize(
    ("text", "why"),
    [
        ("2031-04-10T09:30:00", "zone"),
        ("2031-04-10T09:30", "zone"),
        ("2031-04-10", "invalid"),
        ("2031-02-30T10:00:00Z", "invalid"),
        ("2031-04-10T24:00:00Z", "invalid"),
        ("2031-04-10 09:30:00Z", "invalid"),
        ("2031-04-10T09:30:00+24:00", "invalid"),
        ("tomorrow", "invalid"),
        ("٢٠٣١-٠٤-١٠T٠٩:٣٠:٠٠Z", "invalid"),
    ],
)
def test_a_datetime_needs_a_real_instant_with_a_zone(text: str, why: str) -> None:
    assert kinds.datetime_problem(text) == why


def test_now_is_an_instant_as_stored() -> None:
    now = kinds.now_iso()
    assert kinds.normalize_datetime(now) == now


def test_urls_and_phones() -> None:
    assert all(kinds.is_url(u) for u in ("http://a.example", "https://a.example/p?x=1#y", "https://localhost:8080"))
    assert not any(kinds.is_url(u) for u in ("a.example", "ftp://a.example", "https://", "https://a b.example"))
    assert all(kinds.is_phone(p) for p in ("+44 20 7946 0001", "(020) 7946-0001", "020.7946.0001"))
    assert not any(kinds.is_phone(p) for p in ("12345", "call me maybe", "1" * 21, "+44 20 7946 000a"))


def test_a_percent_has_two_decimals() -> None:
    assert all(kinds.has_two_decimals(v) for v in (0, 12.5, 0.25, 99.99, 100))
    assert not any(kinds.has_two_decimals(v) for v in (12.345, 0.001))


def test_money_is_whole_minor_units() -> None:
    assert kinds.money_problem("12.50", 2) is None
    assert kinds.money_problem("12.5", 2) is None
    assert kinds.money_problem("12.505", 2) == "decimals"
    assert kinds.money_problem("1.5", 0) == "decimals"
    assert kinds.money_problem("abc", 2) == "format"
    assert kinds.money_problem("1e3", 2) == "format"
    assert kinds.money_problem("90071992547409.92", 2) == "big"
    assert kinds.money_minor("12.5", 2) == 1250
    assert kinds.money_minor("-0.05", 2) == -5
    assert kinds.money_minor("7", 0) == 7
    assert kinds.money_minor("1.234", 3) == 1234
    assert kinds.decimal_of_minor(1250, 2) == "12.50"
    assert kinds.decimal_of_minor(-5, 2) == "-0.05"
    assert kinds.decimal_of_minor(7, 0) == "7"
    assert kinds.decimal_of_minor(0, 3) == "0.000"
    for text in ("0.01", "-123456.78", "9007199254740.99"):
        assert kinds.decimal_of_minor(kinds.money_minor(text, 2), 2) == text


@pytest.mark.parametrize(
    ("total", "count", "want"),
    [(3, 2, 2), (5, 2, 2), (7, 2, 4), (1, 3, 0), (2, 3, 1), (-3, 2, -2), (-5, 2, -2), (-7, 2, -4), (3051, 3, 1017), (10, 4, 2), (30, 4, 8)],
)
def test_an_average_of_money_rounds_half_to_even(total: int, count: int, want: int) -> None:
    assert kinds.divide_half_even(total, count) == want


def test_the_money_column_holds_minor_units_and_answers_decimal_text() -> None:
    engine = sa.create_engine("sqlite://")
    table = sa.Table("t", sa.MetaData(), sa.Column("amount", kinds.Money(2)))
    table.metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(table.insert().values(amount="12.5"))
        conn.execute(table.insert().values(amount="-0.05"))
        conn.execute(table.insert().values(amount=None))
        raw = conn.execute(sa.select(sa.type_coerce(table.c.amount, sa.BigInteger))).scalars().all()
        assert raw == [1250, -5, None]
        assert conn.execute(sa.select(table.c.amount)).scalars().all() == ["12.50", "-0.05", None]
        assert conn.execute(sa.select(sa.func.sum(sa.type_coerce(table.c.amount, sa.BigInteger)))).scalar_one() == 1245


MESSAGES = {"notOne": 'not one: "{tag}"', "length": "length", "min": "too few", "max": "too many"}


def test_free_tags_are_trimmed_lowercased_and_once_each() -> None:
    assert kinds.normalize_tags([" Jazz ", "OUTDOOR", "jazz"], True) == ["jazz", "outdoor"]
    assert kinds.normalize_tags(["b", "a", "b"], False) == ["b", "a"]
    assert kinds.tags_problem([" a ", "A"], None, 0, 20, MESSAGES) is None
    assert kinds.tags_problem([""], None, 0, 20, MESSAGES) == "length"
    assert kinds.tags_problem(["x" * 41], None, 0, 20, MESSAGES) == "length"
    assert kinds.tags_problem([], None, 1, 20, MESSAGES) == "too few"
    assert kinds.tags_problem([f"t{i}" for i in range(21)], None, 0, 20, MESSAGES) == "too many"


def test_tags_with_values_are_one_of_them() -> None:
    assert kinds.tags_problem(["a", "b"], ["a", "b", "c"], 1, 3, MESSAGES) is None
    assert kinds.tags_problem(["z"], ["a", "b"], 0, 3, MESSAGES) == 'not one: "z"'
    assert kinds.tags_problem(["a", "a", "a"], ["a", "b"], 0, 1, MESSAGES) is None
