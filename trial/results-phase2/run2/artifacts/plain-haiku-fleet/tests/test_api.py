from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app()) as test_client:
        yield test_client


def make_van(client: TestClient, plate: str = "AB-123-CD", fuel: str = "diesel", tank: int | None = 50) -> str:
    body: dict[str, Any] = {"plate": plate, "make": "Iveco", "fuel": fuel, "tankLitres": tank}
    response = client.post("/vans", json=body)
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()
    return str(data["id"])


def test_van_rules(client: TestClient) -> None:
    bad = client.post("/vans", json={"plate": "ab-1", "make": "X", "fuel": "diesel", "tankLitres": 50})
    assert bad.status_code == 400
    assert "error" in bad.json()
    electric_with_tank = client.post("/vans", json={"plate": "EV-1", "make": "X", "fuel": "electric", "tankLitres": 50})
    assert electric_with_tank.status_code == 400
    diesel_no_tank = client.post("/vans", json={"plate": "DS-1", "make": "X", "fuel": "diesel"})
    assert diesel_no_tank.status_code == 400
    make_van(client)
    duplicate = client.post("/vans", json={"plate": "AB-123-CD", "make": "X", "fuel": "petrol", "tankLitres": 40})
    assert duplicate.status_code == 409


def test_unknown_routes_and_ids_are_json_404(client: TestClient) -> None:
    response = client.get("/vans/nope")
    assert response.status_code == 404
    assert "error" in response.json()
    assert client.get("/no-such-thing").json()["error"]


def test_reading_rules(client: TestClient) -> None:
    van = make_van(client, tank=50)
    first = {"vanId": van, "readAt": "2026-03-02T07:45:00Z", "odometerKm": 1000, "litres": 40, "cost": 61.5, "driver": "Ana"}
    assert client.post("/readings", json=first).status_code == 201
    lower = {**first, "readAt": "2026-03-03T07:45:00Z", "odometerKm": 900, "litres": None, "cost": None}
    assert client.post("/readings", json=lower).status_code == 409
    too_much = {**first, "readAt": "2026-03-04T07:45:00Z", "odometerKm": 1100, "litres": 51}
    assert client.post("/readings", json=too_much).status_code == 409
    no_zone = {**first, "readAt": "2026-03-04T07:45:00"}
    assert client.post("/readings", json=no_zone).status_code == 400
    future = {**first, "readAt": "2099-01-01T00:00:00Z"}
    assert client.post("/readings", json=future).status_code == 400

    detail = client.get(f"/vans/{van}").json()
    assert detail["odometerKm"] == 1000
    assert detail["readingCount"] == 1
    assert detail["litresTotal"] == 40
    assert detail["costTotal"] == 61.5


def test_electric_van_takes_no_litres(client: TestClient) -> None:
    van = make_van(client, plate="EV-7", fuel="electric", tank=None)
    body = {"vanId": van, "readAt": "2026-03-02T07:45:00Z", "odometerKm": 10, "litres": 5, "driver": "Ana"}
    assert client.post("/readings", json=body).status_code == 409


def test_van_with_readings_cannot_be_removed(client: TestClient) -> None:
    van = make_van(client)
    body = {"vanId": van, "readAt": "2026-03-02T07:45:00Z", "odometerKm": 10, "driver": "Ana"}
    assert client.post("/readings", json=body).status_code == 201
    assert client.delete(f"/vans/{van}").status_code == 409


def test_import_is_all_or_nothing(client: TestClient) -> None:
    make_van(client)
    header = "plate,readAt,odometerKm,litres,cost,driver\n"
    bad = header + (
        "AB-123-CD,2026-03-02T07:45:00Z,1000,40,61.5,Ana\n"
        "AB-123-CD,2026-03-03T07:45:00Z,900,,,Ana\n"
    )
    response = client.post("/readings/import", content=bad, headers={"Content-Type": "text/csv"})
    assert response.status_code == 400
    assert "line 3" in response.json()["error"]
    assert client.get("/readings").json()["total"] == 0

    good = header + (
        "AB-123-CD,2026-03-02T07:45:00Z,1000,40,61.5,Ana\n"
        "AB-123-CD,2026-03-03T07:45:00Z,1100,,,Ana\n"
    )
    response = client.post("/readings/import", content=good, headers={"Content-Type": "text/csv"})
    assert response.status_code == 201
    assert response.json() == {"imported": 2}


def test_root_redirects_to_ui(client: TestClient) -> None:
    response = client.get("/", follow_redirects=False)
    assert response.status_code in (302, 307)
    assert response.headers["location"] == "/ui/"
