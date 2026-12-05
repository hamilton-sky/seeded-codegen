from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>app</html>")
    (tmp_path / "assets" / "a.js").write_text("x")
    engine = make_engine(None)
    migrate(engine)
    return TestClient(create_app(engine, dist=tmp_path))


def test_file_database(tmp_path: Path) -> None:
    import server.main  # noqa: F401  (the start-up module imports cleanly)

    path = str(tmp_path / "fleet.db")
    engine = make_engine(path)
    migrate(engine)
    migrate(engine)  # idempotent at head
    c = TestClient(create_app(engine))
    assert c.post("/vans", json={"plate": "AB-9", "make": "X", "fuel": "petrol", "tankLitres": 40}).status_code == 201
    c2 = TestClient(create_app(make_engine(path)))
    assert len(c2.get("/vans").json()) == 1


def test_ui_serving(client: TestClient) -> None:
    assert client.get("/ui/").text == "<html>app</html>"
    assert client.get("/ui/readings/new").text == "<html>app</html>"
    assert client.get("/ui/assets/a.js").text == "x"
    assert client.get("/ui/assets/missing.js").status_code == 404


def test_errors_are_json(client: TestClient) -> None:
    r = client.get("/nowhere")
    assert r.status_code == 404 and "error" in r.json()
    r = client.post("/vans", content="{bad", headers={"content-type": "application/json"})
    assert r.status_code == 400 and "error" in r.json()
    r = client.post("/vans", json={"plate": "AB-1", "make": "X", "fuel": "coal", "tankLitres": 50})
    assert r.status_code == 400
    r = client.post("/vans", json={"plate": "AB-1", "make": "X", "fuel": "diesel", "tankLitres": "50"})
    assert r.status_code == 400
    assert client.get("/readings?limit=abc").status_code == 400
    assert client.get("/vans?fuel=coal").status_code == 400


def test_van_patch_rules(client: TestClient) -> None:
    v = client.post("/vans", json={"plate": "AB-1", "make": "X", "fuel": "diesel", "tankLitres": 80}).json()
    r = client.post(
        "/readings",
        json={"vanId": v["id"], "readAt": "2026-01-01T00:00:00Z", "odometerKm": 5, "litres": 60, "driver": "Al"},
    )
    assert r.status_code == 201
    assert client.patch(f"/vans/{v['id']}", json={"tankLitres": 50}).status_code == 409
    assert client.patch(f"/vans/{v['id']}", json={"fuel": "electric"}).status_code == 409
    assert client.patch(f"/vans/{v['id']}", json={"fuel": "electric", "tankLitres": 50}).status_code == 400
    got = client.patch(f"/vans/{v['id']}", json={"make": "Ford"})
    assert got.status_code == 200 and got.json()["make"] == "Ford"
    e = client.post("/vans", json={"plate": "EV-2", "make": "X", "fuel": "electric"}).json()
    r = client.post(
        "/readings",
        json={"vanId": e["id"], "readAt": "2026-01-01T00:00:00Z", "odometerKm": 5, "litres": 6, "driver": "Al"},
    )
    assert r.status_code == 409
    r = client.post(
        "/readings",
        json={"vanId": e["id"], "readAt": "2026-01-01T00:00:00.5+02:00", "odometerKm": 5, "cost": 3.2, "driver": "Al"},
    )
    assert r.status_code == 201 and r.json()["readAt"] == "2025-12-31T22:00:00.5Z"
    assert r.json()["litres"] is None
