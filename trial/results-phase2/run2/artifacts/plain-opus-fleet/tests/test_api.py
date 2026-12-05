from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app


@pytest.fixture()
def client() -> TestClient:
    return TestClient(create_app())


def van(client: TestClient, **over: Any) -> dict[str, Any]:
    body: dict[str, Any] = {"plate": "AB-123-CD", "make": "Ford Transit", "fuel": "diesel"}
    body["tankLitres"] = 80
    body.update(over)
    r = client.post("/vans", json=body)
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    return data


def reading(client: TestClient, van_id: str, **over: Any) -> Any:
    body: dict[str, Any] = {
        "vanId": van_id,
        "readAt": "2026-03-02T08:45:00+01:00",
        "odometerKm": 1000,
        "litres": 50,
        "cost": 61.5,
        "driver": "Ann",
    }
    body.update(over)
    return client.post("/readings", json=body)


def test_root_redirects(client: TestClient) -> None:
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert r.headers["location"] == "/ui/"


def test_van_crud_and_rules(client: TestClient) -> None:
    v = van(client)
    assert v["odometerKm"] is None and v["readingCount"] == 0 and v["costTotal"] == 0
    assert client.post("/vans", json={"plate": "AB-123-CD", "make": "x", "fuel": "diesel",
                                      "tankLitres": 50}).status_code == 409
    assert client.post("/vans", json={"plate": "ab", "make": "x", "fuel": "diesel",
                                      "tankLitres": 50}).status_code == 400
    assert client.post("/vans", json={"plate": "EV-1", "make": "x", "fuel": "electric",
                                      "tankLitres": 50}).status_code == 400
    assert client.post("/vans", json={"plate": "EV-1", "make": "x",
                                      "fuel": "petrol"}).status_code == 400
    ev = van(client, plate="EV-1", fuel="electric", tankLitres=None)
    assert ev["tankLitres"] is None
    assert [x["plate"] for x in client.get("/vans?fuel=electric").json()] == ["EV-1"]
    r = client.patch(f"/vans/{v['id']}", json={"make": "Iveco"})
    assert r.status_code == 200 and r.json()["make"] == "Iveco"
    assert client.get("/vans/nope").status_code == 404
    assert client.delete(f"/vans/{ev['id']}").status_code == 204


def test_readings(client: TestClient) -> None:
    v = van(client)
    r = reading(client, v["id"])
    assert r.status_code == 201, r.text
    assert r.json()["readAt"] == "2026-03-02T07:45:00Z"
    assert reading(client, v["id"], readAt="2026-03-02T07:45:00").status_code == 400
    assert reading(client, v["id"], readAt="2099-01-01T00:00:00Z").status_code == 400
    assert reading(client, "nope").status_code == 400
    assert reading(client, v["id"], litres=81).status_code == 409
    assert reading(client, v["id"], readAt="2026-03-03T00:00:00Z",
                   odometerKm=999).status_code == 409
    assert reading(client, v["id"], readAt="2026-03-01T00:00:00Z",
                   odometerKm=1001).status_code == 409
    r2 = reading(client, v["id"], readAt="2026-03-05T00:00:00Z", odometerKm=1500, cost=10.25)
    assert r2.status_code == 201
    got = client.get(f"/vans/{v['id']}").json()
    assert got["odometerKm"] == 1500 and got["readingCount"] == 2
    assert got["litresTotal"] == 100 and got["costTotal"] == 71.75
    assert client.patch(f"/readings/{r.json()['id']}", json={"odometerKm": 1600}).status_code == 409
    assert client.delete(f"/vans/{v['id']}").status_code == 409
    page = client.get("/readings", params={"odometerKm.gte": 1200}).json()
    assert page["total"] == 1 and page["items"][0]["odometerKm"] == 1500
    assert client.get(f"/vans/{v['id']}/readings").json()[0]["odometerKm"] == 1000
    assert client.delete(f"/readings/{r2.json()['id']}").status_code == 204
    assert client.get("/readings/nope").json() == {"error": "reading nope not found"}


def test_electric(client: TestClient) -> None:
    ev = van(client, plate="EV-1", fuel="electric", tankLitres=None)
    assert reading(client, ev["id"], litres=5).status_code == 409
    assert reading(client, ev["id"], litres=None, cost=4).status_code == 201


def test_import_all_or_nothing(client: TestClient) -> None:
    van(client)
    good = (
        "plate,readAt,odometerKm,litres,cost,driver\n"
        "AB-123-CD,2026-01-01T08:00:00Z,100,40,50.10,Ann\n"
        "AB-123-CD,2026-01-02T08:00:00Z,200,,,Bob\n"
    )
    bad = good + "AB-123-CD,2026-01-03T08:00:00Z,150,,,Bob\n"
    r = client.post("/readings/import", content=bad, headers={"content-type": "text/csv"})
    assert r.status_code == 400 and "line 4" in r.json()["error"]
    assert client.get("/readings").json()["total"] == 0
    r = client.post("/readings/import", content=good, headers={"content-type": "text/csv"})
    assert r.status_code == 201 and r.json() == {"imported": 2}


def test_import_errors_name_the_line(client: TestClient) -> None:
    van(client)
    text = (
        "plate,readAt,odometerKm,litres,cost,driver\n"
        "AB-123-CD,2026-01-01T08:00:00+01:00,100,40,50.1,Ann\n"
        "XX-9,2026-01-02T08:00:00Z,200,,,Bob\n"
    )
    r = client.post("/readings/import", content=text, headers={"content-type": "text/csv"})
    assert r.status_code == 400 and "line 3" in r.json()["error"]
    r = client.post("/readings/import", content="nope\n", headers={"content-type": "text/csv"})
    assert r.status_code == 400 and "line 1" in r.json()["error"]
    assert client.get("/readings?limit=x").status_code == 400
    assert client.post("/vans", content="{", headers={"content-type": "application/json"}
                       ).status_code == 400


def test_unknown_route_is_json(client: TestClient) -> None:
    r = client.get("/nothing-here")
    assert r.status_code == 404 and "error" in r.json()
