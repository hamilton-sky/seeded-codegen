"""Hand-written tests for Reading's hooks (beforeCreate, beforeUpdate).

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
    "Reading: the app starts with its hooks loaded"
    assert client.get("/readings").status_code == 200


def _van(client: TestClient, plate: str, fuel: str, tank: int | None = None) -> str:
    body: dict = {"plate": plate, "make": "Ford", "fuel": fuel}
    if tank is not None:
        body["tankLitres"] = tank
    r = client.post("/vans", json=body)
    assert r.status_code == 201
    return r.json()["id"]


def _reading(client: TestClient, van: str, at: str, km: int, litres: float | None = None, cost: float | None = None):
    body: dict = {"vanId": van, "readAt": at, "odometerKm": km, "driver": "Ann Lee"}
    if litres is not None:
        body["litres"] = litres
    if cost is not None:
        body["cost"] = cost
    return client.post("/readings", json=body)


def test_odometer_only_goes_up(client: TestClient) -> None:
    van = _van(client, "OD-300-AA", "diesel", 50)
    assert _reading(client, van, "2026-03-01T08:00:00Z", 1000).status_code == 201
    assert _reading(client, van, "2026-03-03T08:00:00Z", 900).status_code == 409
    assert _reading(client, van, "2026-02-28T08:00:00Z", 1200).status_code == 409


def test_litres_not_more_than_the_tank(client: TestClient) -> None:
    van = _van(client, "TK-300-AA", "petrol", 50)
    assert _reading(client, van, "2026-03-01T08:00:00Z", 100, litres=60).status_code == 409
    assert _reading(client, van, "2026-03-01T08:00:00Z", 100, litres=40).status_code == 201


def test_electric_van_takes_no_litres(client: TestClient) -> None:
    van = _van(client, "EV-300-AA", "electric")
    assert _reading(client, van, "2026-03-01T08:00:00Z", 100, litres=5).status_code == 409
    assert _reading(client, van, "2026-03-01T08:00:00Z", 100).status_code == 201


def test_reading_cannot_be_in_the_future(client: TestClient) -> None:
    van = _van(client, "FU-300-AA", "diesel", 50)
    assert _reading(client, van, "2999-01-01T00:00:00Z", 100).status_code == 400


def test_cost_in_whole_cents(client: TestClient) -> None:
    van = _van(client, "CC-300-AA", "diesel", 50)
    assert _reading(client, van, "2026-03-01T08:00:00Z", 100, cost=10.005).status_code == 400
    assert _reading(client, van, "2026-03-01T08:00:00Z", 100, cost=10.5).status_code == 201


def test_unknown_van_is_refused(client: TestClient) -> None:
    assert _reading(client, "no-such-van", "2026-03-01T08:00:00Z", 100).status_code == 400
