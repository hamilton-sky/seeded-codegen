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


def test_name_is_kept_in_lower_case(client: TestClient) -> None:
    "Topic: a new name is stored in lower case"
    r = client.post("/topics", json={"name": "Late Driver"})
    assert r.status_code == 201
    assert r.json()["name"] == "late driver"


def test_update_refuses_upper_case(client: TestClient) -> None:
    "Topic: a rename in upper case is a 400 and changes nothing"
    t = client.post("/topics", json={"name": "bruised fruit"}).json()
    assert client.patch(f"/topics/{t['id']}", json={"name": "Bruised Fruit"}).status_code == 400
    assert client.get(f"/topics/{t['id']}").json()["name"] == "bruised fruit"
