"""Hand-written tests for Reading's hooks (beforeCreate, beforeUpdate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (hookSets: vanId): pin here what your hooks do.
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


def _van(client: TestClient, plate: str, fuel: str, tank: int | None) -> str:
    body: dict[str, object] = {"plate": plate, "make": "Ford Transit", "fuel": fuel}
    if tank is not None:
        body["tankLitres"] = tank
    r = client.post("/vans", json=body)
    assert r.status_code == 201, r.text
    return str(r.json()["id"])


def _reading(van_id: str, **extra: object) -> dict[str, object]:
    body: dict[str, object] = {
        "readAt": "2026-03-02T07:45:00Z",
        "odometerKm": 100,
        "driver": "Ana Lopez",
        "vanId": van_id,
    }
    body.update(extra)
    return body


def test_hooks_loaded(client: TestClient) -> None:
    "Reading: the app starts with its hooks loaded"
    assert client.get("/readings").status_code == 200


def test_reading_in_the_future_is_refused(client: TestClient) -> None:
    "Reading: a read at a future time is refused with 400"
    van = _van(client, "RF-100-AB", "diesel", 60)
    r = client.post("/readings", json=_reading(van, readAt="2999-01-01T00:00:00Z"))
    assert r.status_code == 400
    assert "error" in r.json()


def test_unknown_van_is_refused(client: TestClient) -> None:
    "Reading: a reading for an unknown van is refused with 400"
    r = client.post("/readings", json=_reading("no-such-van"))
    assert r.status_code == 400
    assert "error" in r.json()


def test_litres_over_the_tank_are_refused(client: TestClient) -> None:
    "Reading: more litres than the van's tank is refused with 409"
    van = _van(client, "RT-100-AB", "diesel", 60)
    r = client.post("/readings", json=_reading(van, litres=61, cost=90))
    assert r.status_code == 409
    assert "error" in r.json()


def test_litres_on_an_electric_van_are_refused(client: TestClient) -> None:
    "Reading: litres for an electric van are refused with 409"
    van = _van(client, "RE-100-AB", "electric", None)
    r = client.post("/readings", json=_reading(van, litres=10))
    assert r.status_code == 409
    assert "error" in r.json()


def test_fill_up_within_the_tank_is_kept(client: TestClient) -> None:
    "Reading: a fill-up within the tank is created, and raising it past the tank is refused"
    van = _van(client, "RK-100-AB", "diesel", 60)
    r = client.post("/readings", json=_reading(van, litres=30, cost=45.5))
    assert r.status_code == 201, r.text
    reading_id = r.json()["id"]
    r = client.patch(f"/readings/{reading_id}", json={"litres": 70})
    assert r.status_code == 409
    r = client.patch(f"/readings/{reading_id}", json={"litres": 40})
    assert r.status_code == 200
