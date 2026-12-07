"""Hand-written tests for Topic's hooks (beforeCreate, beforeUpdate)."""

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


def test_name_lower_case_and_unique_without_case(client: TestClient) -> None:
    "Topic: names are kept in lower case and are unique whatever their case"
    r = client.post("/topics", json={"name": "Wrong Item"})
    assert r.status_code == 201
    assert r.json()["name"] == "wrong item"
    dup = client.post("/topics", json={"name": "WRONG ITEM"})
    assert dup.status_code == 409
    assert "error" in dup.json()
    r2 = client.patch(f"/topics/{r.json()['id']}", json={"name": "Missing Item"})
    assert r2.status_code == 200
    assert r2.json()["name"] == "missing item"
