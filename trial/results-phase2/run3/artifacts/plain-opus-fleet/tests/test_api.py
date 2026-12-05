from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


@pytest.fixture()
def client() -> TestClient:
    engine = make_engine(None)
    migrate(engine)
    return TestClient(create_app(engine))


def van(c: TestClient, **kw: Any) -> dict[str, Any]:
    body: dict[str, Any] = {"plate": "AB-123-CD", "make": "Iveco", "fuel": "diesel", "tankLitres": 70}
    body.update(kw)
    r = c.post("/vans", json=body)
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    return data


def reading(c: TestClient, van_id: str, **kw: Any) -> Any:
    body: dict[str, Any] = {
        "vanId": van_id,
        "readAt": "2026-03-02T08:45:00+01:00",
        "odometerKm": 1000,
        "driver": "Sam",
    }
    body.update(kw)
    return c.post("/readings", json=body)


def test_redirect(client: TestClient) -> None:
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert r.headers["location"] == "/ui/"


def test_van_rules(client: TestClient) -> None:
    v = van(client)
    assert v["odometerKm"] is None and v["readingCount"] == 0 and v["tankLitres"] == 70
    assert client.post("/vans", json={"plate": "AB-123-CD", "make": "X", "fuel": "petrol", "tankLitres": 50}).status_code == 409
    assert client.post("/vans", json={"plate": "ab-1", "make": "X", "fuel": "petrol", "tankLitres": 50}).status_code == 400
    assert client.post("/vans", json={"plate": "EV-1", "make": "X", "fuel": "electric", "tankLitres": 50}).status_code == 400
    assert client.post("/vans", json={"plate": "EV-1", "make": "X", "fuel": "diesel"}).status_code == 400
    assert client.post("/vans", json={"plate": "EV-1", "make": "X", "fuel": "diesel", "tankLitres": 10}).status_code == 400
    e = van(client, plate="EV-1", fuel="electric", tankLitres=None)
    assert e["tankLitres"] is None
    assert [x["plate"] for x in client.get("/vans?fuel=electric").json()] == ["EV-1"]
    assert client.get("/vans/nope").status_code == 404
    assert client.get("/vans/nope").json()["error"]
    assert client.delete(f"/vans/{e['id']}").status_code == 204


def test_readings(client: TestClient) -> None:
    v = van(client)
    r = reading(client, v["id"], litres=50.5, cost=61.5)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["readAt"] == "2026-03-02T07:45:00Z" and body["cost"] == 61.5
    assert reading(client, v["id"], readAt="2026-03-03T08:00:00Z", odometerKm=900).status_code == 409
    assert reading(client, v["id"], readAt="2026-03-01T08:00:00Z", odometerKm=1100).status_code == 409
    assert reading(client, v["id"], readAt="2026-03-03T08:00:00Z", odometerKm=1200, litres=80).status_code == 409
    assert reading(client, v["id"], readAt="2026-03-03T08:00:00").status_code == 400
    assert reading(client, v["id"], readAt="2099-03-03T08:00:00Z").status_code == 400
    assert reading(client, v["id"], cost=1.234).status_code == 400
    assert reading(client, "nope").status_code == 400
    r2 = reading(client, v["id"], readAt="2026-03-04T08:00:00Z", odometerKm=1300, litres=10, cost=12)
    assert r2.status_code == 201
    assert client.patch(f"/readings/{r2.json()['id']}", json={"odometerKm": 999}).status_code == 409
    assert client.patch(f"/readings/{r2.json()['id']}", json={"odometerKm": 1400}).status_code == 200
    got = client.get(f"/vans/{v['id']}").json()
    assert got["odometerKm"] == 1400 and got["readingCount"] == 2
    assert got["litresTotal"] == 60.5 and got["costTotal"] == 73.5
    assert client.delete(f"/vans/{v['id']}").status_code == 409
    page = client.get("/readings", params={"odometerKm.gte": 1001, "limit": 10}).json()
    assert page["total"] == 1 and page["items"][0]["odometerKm"] == 1400
    assert len(client.get(f"/vans/{v['id']}/readings").json()) == 2
    assert client.get("/vans/nope/readings").status_code == 404
    assert client.delete(f"/readings/{r2.json()['id']}").status_code == 204


def test_import(client: TestClient) -> None:
    v = van(client)
    head = "plate,readAt,odometerKm,litres,cost,driver\n"
    bad = head + "AB-123-CD,2026-01-01T08:00:00Z,100,,,Sam\nAB-123-CD,2026-01-02T08:00:00Z,50,,,Sam\n"
    r = client.post("/readings/import", content=bad, headers={"content-type": "text/csv"})
    assert r.status_code == 400 and "line 3" in r.json()["error"]
    assert client.get("/readings").json()["total"] == 0
    good = head + "AB-123-CD,2026-01-01T08:00:00Z,100,40,55.2,Sam\nAB-123-CD,2026-01-02T08:00:00Z,150,,,Al\n"
    r = client.post("/readings/import", content=good, headers={"content-type": "text/csv"})
    assert r.status_code == 201 and r.json() == {"imported": 2}
    assert client.get(f"/vans/{v['id']}").json()["readingCount"] == 2
