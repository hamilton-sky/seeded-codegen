"""
Tests of the list helpers (python-runtime/server/listing.py): search, ranges, sorting and link ids, the counterpart of
src/backend/list-runtime.test.ts for the TypeScript app's list-parse.ts. Run from python-runtime/ like the others.
"""

import pytest
from sqlalchemy import Column, Integer, MetaData, String, Table, create_engine, select
from starlette.datastructures import QueryParams

from server.http import HttpError
from server.listing import (
    MAX_LINK_IDS,
    like_pattern,
    link_ids,
    parse_bound,
    range_where,
    search_where,
    sort_order,
)

metadata = MetaData()
books = Table(
    "books",
    metadata,
    Column("id", String, primary_key=True),
    Column("title", String),
    Column("author", String),
    Column("pages", Integer),
    Column("born", String),
)
ROWS = [
    {"id": "1", "title": "Dune", "author": "Frank", "pages": 600, "born": "1965-08-01"},
    {"id": "2", "title": "100% Pure_Joy", "author": "Nobody", "pages": 300, "born": None},
    {"id": "3", "title": "back\\slash", "author": "Anon", "pages": 20, "born": "2001-01-01"},
    {"id": "4", "title": "apple", "author": "Zed", "pages": None, "born": "1999-12-31"},
]
engine = create_engine("sqlite://")
metadata.create_all(engine)
with engine.begin() as conn:
    conn.execute(books.insert(), ROWS)


def ids(where: object = None, order: list[object] | None = None) -> list[str]:
    stmt = select(books.c.id)
    if where is not None:
        stmt = stmt.where(where)  # type: ignore[arg-type]
    stmt = stmt.order_by(*(order or []), books.c.id)  # type: ignore[arg-type]
    with engine.connect() as conn:
        return [r[0] for r in conn.execute(stmt)]


def q(**params: str) -> QueryParams:
    return QueryParams(params)


def test_like_pattern_escapes_the_three_characters() -> None:
    assert like_pattern("a%b_c\\d") == "%a\\%b\\_c\\\\d%"


def test_search_is_a_plain_case_insensitive_substring_of_any_column() -> None:
    cols = [books.c.title, books.c.author]
    assert ids(search_where(q(q="DUNE"), cols)) == ["1"]
    assert ids(search_where(q(q="nobody"), cols)) == ["2"]
    assert ids(search_where(q(q="dune frank"), cols)) == ["1"]
    assert ids(search_where(q(q="dune zed"), cols)) == []


@pytest.mark.parametrize("text", ["%", "_", "\\"])
def test_search_wildcards_are_plain_characters(text: str) -> None:
    found = ids(search_where(q(q=text), [books.c.title]))
    assert found == {"%": ["2"], "_": ["2"], "\\": ["3"]}[text]
    assert ids(search_where(q(q="D_ne"), [books.c.title])) == []
    assert ids(search_where(q(q="D%e"), [books.c.title])) == []


def test_search_with_nothing_to_look_for_adds_nothing() -> None:
    assert search_where(q(q="   "), [books.c.title]) is None
    assert search_where(QueryParams(""), [books.c.title]) is None


def test_ranges_are_inclusive_and_either_end_may_be_left_out() -> None:
    ranges = {"pages": (books.c.pages, "integer"), "born": (books.c.born, "date")}
    assert ids(range_where(q(pagesMin="300"), ranges)) == ["1", "2"]  # type: ignore[arg-type]
    assert ids(range_where(q(pagesMax="300"), ranges)) == ["2", "3"]  # type: ignore[arg-type]
    assert ids(range_where(q(pagesMin="20", pagesMax="20"), ranges)) == ["3"]  # type: ignore[arg-type]
    assert ids(range_where(q(bornMin="1999-12-31", bornMax="2001-01-01"), ranges)) == ["3", "4"]  # type: ignore[arg-type]
    assert range_where(q(pagesMin="", pagesMax=""), ranges) is None  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("param", "kind", "value"),
    [("pagesMin", "integer", "1.5"), ("pagesMax", "number", "abc"), ("bornMin", "date", "2001-13-40"), ("bornMax", "datetime", "2001-01-01")],
)
def test_a_bad_bound_is_a_400_naming_the_parameter(param: str, kind: str, value: str) -> None:
    with pytest.raises(HttpError) as raised:
        parse_bound(q(**{param: value}), param, kind)  # type: ignore[arg-type]
    assert raised.value.status == 400
    assert raised.value.field == param


def test_a_repeated_bound_is_a_400() -> None:
    with pytest.raises(HttpError):
        parse_bound(QueryParams([("pagesMin", "1"), ("pagesMin", "2")]), "pagesMin", "integer")


def test_sort_puts_nulls_last_either_way_and_ignores_case_in_text() -> None:
    sortable = {"title": (books.c.title, True), "pages": (books.c.pages, False)}
    assert ids(order=sort_order(q(sort="title"), sortable)) == ["2", "4", "3", "1"]
    assert ids(order=sort_order(q(sort="pages"), sortable)) == ["3", "2", "1", "4"]
    assert ids(order=sort_order(q(sort="-pages"), sortable)) == ["1", "2", "3", "4"]
    assert ids(order=sort_order(q(sort="-title"), sortable)) == ["1", "3", "4", "2"]
    assert sort_order(q(sort=""), sortable) == []


@pytest.mark.parametrize("bad", ["nope", "-nope", "id", "-"])
def test_sort_by_a_field_that_is_not_sortable_is_a_400_naming_sort(bad: str) -> None:
    with pytest.raises(HttpError) as raised:
        sort_order(q(sort=bad), {"title": (books.c.title, True)})
    assert raised.value.field == "sort"


def test_link_ids_are_deduplicated_and_must_be_an_array_of_strings() -> None:
    assert link_ids({}, "tagIds") is None
    assert link_ids({"tagIds": ["b", "a", "b"]}, "tagIds") == ["b", "a"]
    assert link_ids({"tagIds": []}, "tagIds") == []
    for bad in ("x", [1], {"id": "a"}, None, ["a", None]):
        with pytest.raises(HttpError) as raised:
            link_ids({"tagIds": bad}, "tagIds")
        assert raised.value.field == "tagIds"
    with pytest.raises(HttpError):
        link_ids({"tagIds": [str(i) for i in range(MAX_LINK_IDS + 1)]}, "tagIds")


def test_an_instant_bound_is_written_in_utc_to_the_millisecond() -> None:
    assert parse_bound(q(atMin="2031-04-10T09:30:00+02:00"), "atMin", "instant") == "2031-04-10T07:30:00.000Z"  # type: ignore[arg-type]
    assert parse_bound(q(atMin="2031-04-10 09:30Z"), "atMin", "instant") == "2031-04-10T09:30:00.000Z"  # type: ignore[arg-type]
    for bad in ("2031-04-10T09:30:00", "2031-04-10", "2031-02-30T10:00:00Z", "soon"):
        with pytest.raises(HttpError) as raised:
            parse_bound(q(atMin=bad), "atMin", "instant")  # type: ignore[arg-type]
        assert raised.value.status == 400
        assert raised.value.field == "atMin"


def test_a_money_bound_has_at_most_the_currencys_decimals() -> None:
    assert parse_bound(q(priceMin="10.50"), "priceMin", "money", 2) == "10.50"  # type: ignore[arg-type]
    assert parse_bound(q(priceMin="1000"), "priceMin", "money", 0) == "1000"  # type: ignore[arg-type]
    for bad, scale in (("10.505", 2), ("1.5", 0), ("abc", 2), ("9999999999999999", 2)):
        with pytest.raises(HttpError) as raised:
            parse_bound(q(priceMin=bad), "priceMin", "money", scale)  # type: ignore[arg-type]
        assert raised.value.status == 400
        assert raised.value.field == "priceMin"
