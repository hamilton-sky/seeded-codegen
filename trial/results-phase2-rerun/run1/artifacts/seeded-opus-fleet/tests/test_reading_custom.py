"""Hand-written tests for Reading's hooks (beforeCreate, beforeUpdate)."""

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


def _van(client: TestClient, plate: str, fuel: str = "diesel", tank: float | None = 60) -> str:
    body: dict[str, object] = {"plate": plate, "make": "Ford", "fuel": fuel}
    if tank is not None:
        body["tankLitres"] = tank
    r = client.post("/vans", json=body)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _reading(van_id: str, at: str, km: int, **extra: object) -> dict[str, object]:
    return {"vanId": van_id, "readAt": at, "odometerKm": km, "driver": "Sam", **extra}


def test_hooks_loaded(client: TestClient) -> None:
    "Reading: the app starts with its hooks loaded"
    assert client.get("/readings").status_code == 200


def test_unknown_van_and_future(client: TestClient) -> None:
    "Reading: an unknown van and a time in the future are 400"
    assert client.post("/readings", json=_reading("nope", "2025-01-01T08:00:00Z", 10)).status_code == 400
    van_id = _van(client, "FU-1")
    assert client.post("/readings", json=_reading(van_id, "2999-01-01T08:00:00Z", 10)).status_code == 400


def test_litres_rules(client: TestClient) -> None:
    "Reading: litres above the tank, or for an electric van, are 409"
    van_id = _van(client, "LT-1", tank=60)
    r = client.post("/readings", json=_reading(van_id, "2025-01-01T08:00:00Z", 100, litres=61))
    assert r.status_code == 409
    r = client.post("/readings", json=_reading(van_id, "2025-01-01T08:00:00Z", 100, litres=60, cost=95.5))
    assert r.status_code == 201
    ev = _van(client, "EV-1", fuel="electric", tank=None)
    assert client.post("/readings", json=_reading(ev, "2025-01-01T08:00:00Z", 5, litres=1)).status_code == 409


def test_odometer_order(client: TestClient) -> None:
    "Reading: the odometer may not go down in time order, on create and on change"
    van_id = _van(client, "OD-1")
    a = client.post("/readings", json=_reading(van_id, "2025-02-01T08:00:00Z", 1000))
    b = client.post("/readings", json=_reading(van_id, "2025-03-01T08:00:00+01:00", 2000))
    assert a.status_code == 201 and b.status_code == 201
    assert b.json()["readAt"].endswith("Z")
    assert client.post("/readings", json=_reading(van_id, "2025-02-15T08:00:00Z", 900)).status_code == 409
    assert client.post("/readings", json=_reading(van_id, "2025-02-15T08:00:00Z", 2500)).status_code == 409
    assert client.post("/readings", json=_reading(van_id, "2025-02-15T08:00:00Z", 1500)).status_code == 201
    assert client.patch(f"/readings/{a.json()['id']}", json={"odometerKm": 1600}).status_code == 409
    assert client.patch(f"/readings/{a.json()['id']}", json={"odometerKm": 1100}).status_code == 200
