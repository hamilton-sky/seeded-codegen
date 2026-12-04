"""
Tests of the runtime itself (python-runtime/server/), not of a generated app: render.ts does not copy this folder.
Run from python-runtime/ with any generated app's venv: ``<app>/.venv/bin/python -m pytest -p no:cacheprovider tests``.
"""

import logging
import sqlite3
from pathlib import Path

import pytest
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
from sqlalchemy import CheckConstraint, Column, Computed, Float, MetaData, Table, create_engine, text
from sqlalchemy.pool import StaticPool

from server.db import database_url
from server.http import install, path_id, request_body


def make_app() -> FastAPI:
    """The runtime's body reader and error handlers, with a list route and a row route shaped like a generated app's."""
    app = FastAPI(redirect_slashes=False)
    install(app, MetaData())

    @app.get("/items")
    def list_items() -> JSONResponse:
        return JSONResponse([])

    @app.post("/items")
    def create_item(request: Request) -> JSONResponse:
        return JSONResponse(request_body(request), status_code=201)

    @app.get("/items/{id}")
    def get_item(request: Request) -> JSONResponse:
        return JSONResponse({"id": path_id(request, "Item")}, status_code=418)

    return app


@pytest.fixture
def client() -> TestClient:
    return TestClient(make_app(), raise_server_exceptions=False)


@pytest.mark.parametrize("charset", ["idna", "undefined", "latin-1", "iso-8859-1", "utf8", "ascii", "cp1252", ""])
def test_a_charset_that_does_not_start_with_utf_is_415(client: TestClient, charset: str, caplog: pytest.LogCaptureFixture) -> None:
    """express.json() refuses any charset not starting with ``utf-`` (RFC 7159 sec 8.1); nothing is logged."""
    with caplog.at_level(logging.ERROR, logger="server"):
        r = client.post("/items", headers={"content-type": f"application/json; charset={charset}"}, content=b'{"a": "x"}')
    assert (r.status_code, r.json()) == (415, {"error": "the body could not be read"})
    assert caplog.records == []


@pytest.mark.parametrize("charset", ["utf-9", "utf-idna"])
def test_a_utf_charset_python_does_not_know_is_415(client: TestClient, charset: str) -> None:
    """A ``utf-`` name with no codec is a 415, as for iconv in the TypeScript app."""
    r = client.post("/items", headers={"content-type": f"application/json; charset={charset}"}, content=b'{"a": "x"}')
    assert (r.status_code, r.json()) == (415, {"error": "the body could not be read"})


@pytest.mark.parametrize(("charset", "encoding"), [("utf-8", "utf-8"), ("UTF-8", "utf-8"), ('"utf-8"', "utf-8"), ("utf-16le", "utf-16-le"), ("utf-16be", "utf-16-be")])
def test_a_utf_charset_is_read(client: TestClient, charset: str, encoding: str) -> None:
    """The charsets express.json() reads still are: the body is decoded with them."""
    r = client.post("/items", headers={"content-type": f"application/json; charset={charset}"}, content='{"a": "é"}'.encode(encoding))
    assert (r.status_code, r.json()) == (201, {"a": "é"})


def test_no_charset_is_utf_8(client: TestClient) -> None:
    r = client.post("/items", headers={"content-type": "application/json"}, content='{"a": "é"}'.encode())
    assert (r.status_code, r.json()) == (201, {"a": "é"})


@pytest.mark.parametrize(("path", "id_"), [("/items/a%2Fb", "a/b"), ("/items/a%2fb", "a/b"), ("/items/a%252Fb", "a%2Fb"), ("/items/a%2F", "a/"), ("/items/%2F", "/")])
def test_an_encoded_slash_stays_inside_the_id(client: TestClient, path: str, id_: str) -> None:
    """Express routes on the raw path: ``%2F`` is part of the ``:id`` segment, so the route (and its 404) is the resource's."""
    r = client.get(path)
    assert (r.status_code, r.json()) == (418, {"id": id_})


def test_an_encoded_slash_is_not_a_trailing_slash(client: TestClient) -> None:
    """``/items%2F`` is not ``/items/``: no route has that segment, so it is the app's 404."""
    r = client.get("/items%2F")
    assert (r.status_code, r.json()) == (404, {"error": "not found"})


def test_routing_is_unchanged_for_plain_paths(client: TestClient) -> None:
    """A trailing slash is still dropped, a plain id still routes, an id that cannot be decoded is still a 400."""
    assert (client.get("/items/").status_code, client.get("/items/").json()) == (200, [])
    assert client.get("/items/abc").json() == {"id": "abc"}
    assert client.get("/items/a%20b").json() == {"id": "a b"}
    r = client.get("/items/%ZZ")
    assert (r.status_code, r.json()) == (400, {"error": "the URL is not valid"})
    assert client.get("/nope").json() == {"error": "not found"}
    assert client.get("/items/a/b").json() == {"error": "not found"}


@pytest.mark.parametrize("name", ["a?b.db", "a#b.db", "a%20b.db", "a b.db"])
def test_sqlite_path_is_a_file_name_not_a_url(tmp_path: Path, name: str) -> None:
    """A SQLITE_PATH holding ``?``, ``#`` or ``%`` names that very file."""
    path = tmp_path / name
    engine = create_engine(database_url(str(path)))
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE t (x INTEGER)"))
    engine.dispose()
    assert path.is_file()
    with sqlite3.connect(path) as raw:
        assert raw.execute("SELECT name FROM sqlite_master").fetchall() == [("t",)]


def test_no_sqlite_path_is_in_memory() -> None:
    assert database_url(None).database is None
    assert database_url("").database is None


@pytest.mark.parametrize(
    ("a", "status", "error"),
    [
        (1.7976931348623157e308, 400, {"error": "A value is not valid for the database"}),
        (-1.0, 400, {"error": "A must be 0 or more", "field": "a"}),
        (2.0, 201, None),
    ],
)
def test_a_computed_check_is_the_typescript_apps_data_exception(a: float, status: int, error: dict[str, str] | None) -> None:
    """
    A CHECK named ``<table>_<column>_computed`` (render-sqlalchemy.ts) stands for Postgres refusing to work the column
    out: the TypeScript app's 400 for a data exception. A ``_min`` CHECK says what the app's messages say for it.
    """
    metadata = MetaData()
    metadata.info["db_messages"] = {"check:things_a_min": {"message": "A must be 0 or more", "field": "a"}}
    things = Table(
        "things",
        metadata,
        Column("a", Float()),
        Column("q", Float(), Computed('"a" * 2', persisted=True)),
        CheckConstraint('("a" * 2) BETWEEN -1.7976931348623157e308 AND 1.7976931348623157e308', name="things_q_computed"),
        CheckConstraint('"a" >= 0', name="things_a_min"),
    )
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    metadata.create_all(engine)
    app = FastAPI(redirect_slashes=False)
    install(app, metadata)

    @app.post("/things")
    def create_thing() -> JSONResponse:
        with engine.begin() as conn:
            conn.execute(things.insert().values(a=a))
        return JSONResponse({}, status_code=201)

    r = TestClient(app, raise_server_exceptions=False).post("/things", json={})
    assert r.status_code == status
    if error is not None:
        assert r.json() == error
