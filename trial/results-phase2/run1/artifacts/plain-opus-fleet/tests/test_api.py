from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


@pytest.fixture
def client() -> Iterator[TestClient]:
    engine = make_engine(None)
    migrate(engine)
    with TestClient(create_app(engine)) as c:
        yield c


def make_van(client: TestClient, **over: Any) -> dict[str, Any]:
    body: dict[str, Any] = {"plate": "AB-123-CD", "make": "Ford Transit", "fuel": "diesel", "tankLitres": 80}
    body.update(over)
    r = client.post("/vans", json=body)
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    return data


def reading(van_id: str, **over: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "vanId": van_id,
        "readAt": "2026-03-02T08:45:00+01:00",
        "odometerKm": 1000,
        "driver": "Ana",
    }
    body.update(over)
    return body


def test_van_crud_and_validation(client: TestClient) -> None:
    van = make_van(client)
    assert van["odometerKm"] is None and van["readingCount"] == 0 and van["costTotal"] == 0
    assert client.post("/vans", json={"plate": "AB-123-CD", "make": "X", "fuel": "petrol", "tankLitres": 50}).status_code == 409
    for bad in (
        {"plate": "ab-1", "make": "X", "fuel": "petrol", "tankLitres": 50},
        {"plate": "EV-1", "make": "X", "fuel": "electric", "tankLitres": 50},
        {"plate": "PE-1", "make": "X", "fuel": "petrol"},
        {"plate": "PE-1", "make": "X", "fuel": "petrol", "tankLitres": 201},
        {"plate": "PE-1", "make": "", "fuel": "petrol", "tankLitres": 50},
    ):
        r = client.post("/vans", json=bad)
        assert r.status_code == 400 and "error" in r.json()
    ev = make_van(client, plate="EV-1", fuel="electric", tankLitres=None)
    assert ev["tankLitres"] is None
    assert [v["id"] for v in client.get("/vans?fuel=electric").json()] == [ev["id"]]
    assert client.patch(f"/vans/{van['id']}", json={"make": "Renault"}).json()["make"] == "Renault"
    assert client.get("/vans/nope").status_code == 404
    assert client.delete(f"/vans/{ev['id']}").status_code == 204


def test_readings_rules(client: TestClient) -> None:
    van = make_van(client)
    r = client.post("/readings", json=reading(van["id"], litres=40.5, cost=61.5))
    assert r.status_code == 201, r.text
    first = r.json()
    assert first["readAt"] == "2026-03-02T07:45:00Z" and first["cost"] == 61.5
    assert client.post("/readings", json=reading(van["id"], readAt="2026-03-03T08:00:00Z", odometerKm=900)).status_code == 409
    assert client.post("/readings", json=reading(van["id"], readAt="2026-03-01T08:00:00Z", odometerKm=1100)).status_code == 409
    assert client.post("/readings", json=reading(van["id"], litres=81)).status_code == 409
    assert client.post("/readings", json=reading(van["id"], readAt="2026-03-02T08:00:00")).status_code == 400
    assert client.post("/readings", json=reading(van["id"], readAt="2999-01-01T00:00:00Z")).status_code == 400
    assert client.post("/readings", json=reading("nope")).status_code == 400
    assert client.post("/readings", json=reading(van["id"], cost=1.234)).status_code == 400
    second = client.post("/readings", json=reading(van["id"], readAt="2026-03-04T08:00:00Z", odometerKm=1500)).json()
    assert client.patch(f"/readings/{first['id']}", json={"odometerKm": 1600}).status_code == 409
    assert client.patch(f"/readings/{first['id']}", json={"odometerKm": 1200}).status_code == 200
    v = client.get(f"/vans/{van['id']}").json()
    assert v["odometerKm"] == 1500 and v["readingCount"] == 2 and v["litresTotal"] == 40.5
    assert client.delete(f"/vans/{van['id']}").status_code == 409
    page = client.get("/readings", params={"odometerKm.gte": 1300, "limit": 10}).json()
    assert page["total"] == 1 and page["items"][0]["id"] == second["id"]
    assert [x["id"] for x in client.get(f"/vans/{van['id']}/readings").json()] == [first["id"], second["id"]]
    assert client.delete(f"/readings/{second['id']}").status_code == 204


def test_import_all_or_nothing(client: TestClient) -> None:
    make_van(client)
    good = "plate,readAt,odometerKm,litres,cost,driver\nAB-123-CD,2025-01-01T08:00:00Z,100,30,45.5,Ana\n"
    bad = good + "AB-123-CD,2025-01-02T08:00:00Z,50,,,Ana\n"
    r = client.post("/readings/import", content=bad, headers={"content-type": "text/csv"})
    assert r.status_code == 400 and "line 3" in r.json()["error"]
    assert client.get("/readings").json()["total"] == 0
    r = client.post("/readings/import", content=good, headers={"content-type": "text/csv"})
    assert r.status_code == 201 and r.json() == {"imported": 1}


def test_ui_routes(tmp_path: Any) -> None:
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>app</html>")
    (tmp_path / "assets" / "a.js").write_text("js")
    engine = make_engine(None)
    migrate(engine)
    with TestClient(create_app(engine, tmp_path)) as c:
        assert c.get("/ui/").text == "<html>app</html>"
        assert c.get("/ui/vans/new").text == "<html>app</html>"
        assert c.get("/ui/assets/a.js").text == "js"
        assert c.get("/ui/assets/missing.js").status_code == 404


def test_errors_are_json(client: TestClient) -> None:
    r = client.get("/nowhere")
    assert r.status_code == 404 and "error" in r.json()
    assert client.get("/", follow_redirects=False).headers["location"] == "/ui/"
