"""Hand-written tests for Van's hooks (beforeCreate, beforeUpdate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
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
    "Van: the app starts with its hooks loaded"
    assert client.get("/vans").status_code == 200


def test_electric_van_with_a_tank_is_refused(client: TestClient) -> None:
    "Van: an electric van with a tank is refused with 400"
    r = client.post("/vans", json={"plate": "EV-001-AA", "make": "Renault Kangoo", "fuel": "electric", "tankLitres": 50})
    assert r.status_code == 400
    assert "error" in r.json()


def test_diesel_van_without_a_tank_is_refused(client: TestClient) -> None:
    "Van: a diesel van with no tank is refused with 400"
    r = client.post("/vans", json={"plate": "DV-001-AA", "make": "Ford Transit", "fuel": "diesel"})
    assert r.status_code == 400
    assert "error" in r.json()


def test_fuel_change_keeps_the_tank_rule(client: TestClient) -> None:
    "Van: changing a diesel van to electric while it has a tank is refused with 400"
    r = client.post("/vans", json={"plate": "DV-002-AA", "make": "Ford Transit", "fuel": "diesel", "tankLitres": 80})
    assert r.status_code == 201, r.text
    van_id = r.json()["id"]
    r = client.patch(f"/vans/{van_id}", json={"fuel": "electric"})
    assert r.status_code == 400
    assert "error" in r.json()
