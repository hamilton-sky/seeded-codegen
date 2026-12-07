"""Hand-written tests for Topic's hooks (beforeCreate, beforeUpdate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (hookSets: name): pin here what your hooks do.
"""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    """The app on its own in-memory database."""
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def test_hooks_loaded(client: TestClient) -> None:
    "Topic: the app starts with its hooks loaded"
    assert client.get("/topics").status_code == 200


def test_name_is_stored_in_lower_case(client: TestClient) -> None:
    "Topic: a name is kept in lower case on create and on update"
    r = client.post("/topics", json={"name": "Bruised Fruit"})
    assert r.status_code == 201
    assert r.json()["name"] == "bruised fruit"
    r = client.patch(f"/topics/{r.json()['id']}", json={"name": "Stale Bread"})
    assert r.status_code == 200
    assert r.json()["name"] == "stale bread"


def test_names_differing_only_in_case_clash(client: TestClient) -> None:
    "Topic: two names that differ only in case are a 409"
    assert client.post("/topics", json={"name": "Cold Milk"}).status_code == 201
    assert client.post("/topics", json={"name": "COLD MILK"}).status_code == 409
