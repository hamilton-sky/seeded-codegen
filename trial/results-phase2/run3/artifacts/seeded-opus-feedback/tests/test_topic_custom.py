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


def test_name_lower_case_and_unique(client: TestClient) -> None:
    "Topic: the name is kept in lower case and is unique whatever its case"
    r = client.post("/topics", json={"name": "Bruised Fruit"})
    assert r.status_code == 201
    assert r.json()["name"] == "bruised fruit"
    assert r.json()["feedbackCount"] == 0
    assert r.json()["averageScore"] is None
    assert client.post("/topics", json={"name": "BRUISED FRUIT"}).status_code == 409
    p = client.patch(f"/topics/{r.json()['id']}", json={"name": "Soft Fruit"})
    assert p.status_code == 200
    assert p.json()["name"] == "soft fruit"
