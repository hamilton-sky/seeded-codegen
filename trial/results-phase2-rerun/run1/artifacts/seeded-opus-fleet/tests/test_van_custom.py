"""Hand-written tests for Van's hooks (beforeCreate, beforeUpdate)."""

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
    "Van: the app starts with its hooks loaded"
    assert client.get("/vans").status_code == 200


def test_plate_shape(client: TestClient) -> None:
    "Van: a plate not like AB-123-CD is 400"
    r = client.post("/vans", json={"plate": "ab 123", "make": "Ford", "fuel": "diesel", "tankLitres": 80})
    assert r.status_code == 400
    assert "error" in r.json()
    r = client.post("/vans", json={"plate": "AB-123-CD", "make": "Ford", "fuel": "diesel", "tankLitres": 80})
    assert r.status_code == 201


def test_tank_rule(client: TestClient) -> None:
    "Van: an electric van has no tank, every other van has one"
    r = client.post("/vans", json={"plate": "EL-1", "make": "Renault", "fuel": "electric", "tankLitres": 50})
    assert r.status_code == 400
    r = client.post("/vans", json={"plate": "DS-1", "make": "Iveco", "fuel": "petrol"})
    assert r.status_code == 400
    r = client.post("/vans", json={"plate": "EL-2", "make": "Renault", "fuel": "electric"})
    assert r.status_code == 201
    assert r.json().get("tankLitres") is None
    r = client.patch(f"/vans/{r.json()['id']}", json={"fuel": "diesel"})
    assert r.status_code == 400


def test_patch_plate_shape(client: TestClient) -> None:
    "Van: a PATCH to a bad plate is 400 and changes nothing"
    r = client.post("/vans", json={"plate": "PP-9", "make": "Ford", "fuel": "diesel", "tankLitres": 70})
    van_id = r.json()["id"]
    assert client.patch(f"/vans/{van_id}", json={"plate": "pp_9"}).status_code == 400
    assert client.get(f"/vans/{van_id}").json()["plate"] == "PP-9"
