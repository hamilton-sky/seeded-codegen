from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx import Response

from server.app import create_app
from server.db import make_engine, migrate


@pytest.fixture
def client() -> Iterator[TestClient]:
    engine = make_engine(None)
    migrate(engine)
    with TestClient(create_app(engine)) as test_client:
        yield test_client


def js(response: Response) -> Any:
    return response.json()


def make_van(client: TestClient, plate: str = "AB-123-CD", fuel: str = "diesel", tank: float | None = 60.0) -> str:
    body: dict[str, object] = {"plate": plate, "make": "Iveco", "fuel": fuel, "tankLitres": tank}
    response = client.post("/vans", json=body)
    assert response.status_code == 201, response.text
    van_id: str = js(response)["id"]
    return van_id


def reading(client: TestClient, van_id: str, read_at: str, odometer: int, **extra: object) -> Response:
    body: dict[str, object] = {"vanId": van_id, "readAt": read_at, "odometerKm": odometer, "driver": "Ada Park"}
    body.update(extra)
    return client.post("/readings", json=body)


def test_van_rules(client: TestClient) -> None:
    make_van(client)
    duplicate = client.post("/vans", json={"plate": "AB-123-CD", "make": "Iveco", "fuel": "diesel", "tankLitres": 60})
    assert duplicate.status_code == 409
    bad_plate = client.post("/vans", json={"plate": "ab", "make": "Iveco", "fuel": "diesel", "tankLitres": 60})
    assert bad_plate.status_code == 400 and "error" in js(bad_plate)
    electric_tank = client.post("/vans", json={"plate": "EV-1", "make": "Nissan", "fuel": "electric", "tankLitres": 60})
    assert electric_tank.status_code == 400
    no_tank = client.post("/vans", json={"plate": "DZ-9", "make": "Iveco", "fuel": "petrol"})
    assert no_tank.status_code == 400


def test_odometer_order(client: TestClient) -> None:
    van = make_van(client)
    assert reading(client, van, "2026-03-02T07:45:00Z", 1000).status_code == 201
    assert reading(client, van, "2026-03-03T07:45:00Z", 1500).status_code == 201
    assert reading(client, van, "2026-03-04T07:45:00+01:00", 1200).status_code == 409
    assert reading(client, van, "2026-03-02T12:00:00Z", 1200).status_code == 201


def test_litres_and_time_rules(client: TestClient) -> None:
    van = make_van(client)
    assert reading(client, van, "2026-03-02T07:45:00Z", 1000, litres=61).status_code == 409
    assert reading(client, van, "2026-03-02T07:45:00", 1000).status_code == 400
    assert reading(client, van, "2099-01-01T00:00:00Z", 1000).status_code == 400
    electric = make_van(client, plate="EV-1", fuel="electric", tank=None)
    assert reading(client, electric, "2026-03-02T07:45:00Z", 10, litres=5).status_code == 409


def test_import_is_all_or_nothing(client: TestClient) -> None:
    make_van(client)
    csv_text = (
        "plate,readAt,odometerKm,litres,cost,driver\n"
        "AB-123-CD,2026-03-02T07:45:00Z,1000,,,Ada Park\n"
        "AB-123-CD,2026-03-03T07:45:00Z,900,,,Ada Park\n"
    )
    response = client.post("/readings/import", content=csv_text, headers={"Content-Type": "text/csv"})
    assert response.status_code == 400
    assert "line 3" in js(response)["error"]
    listed = js(client.get("/readings"))
    assert listed["total"] == 0


def test_van_with_readings_cannot_be_removed(client: TestClient) -> None:
    van = make_van(client)
    created = reading(client, van, "2026-03-02T07:45:00Z", 1000, litres=20.5, cost=61.5)
    assert js(created)["cost"] == 61.5
    assert client.delete(f"/vans/{van}").status_code == 409
    assert client.delete(f"/readings/{js(created)['id']}").status_code == 204
    assert client.delete(f"/vans/{van}").status_code == 204


def test_paging(client: TestClient) -> None:
    van = make_van(client)
    for day, odometer in ((2, 1000), (3, 1100), (4, 1200)):
        assert reading(client, van, f"2026-03-0{day}T07:45:00Z", odometer).status_code == 201
    page = js(client.get("/readings", params={"limit": 2}))
    assert page["total"] == 3 and len(page["items"]) == 2
    assert len(js(client.get("/readings", params={"limit": 2, "offset": 2}))["items"]) == 1


def test_errors_are_json(client: TestClient) -> None:
    missing = client.get("/vans/nope")
    assert missing.status_code == 404 and "error" in js(missing)
    assert client.get("/nowhere").status_code == 404
    redirect = client.get("/", follow_redirects=False)
    assert redirect.status_code in (302, 307) and redirect.headers["location"] == "/ui/"
