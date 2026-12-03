from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


@pytest.fixture()
def client() -> Iterator[TestClient]:
    engine = make_engine(None)
    migrate(engine)
    with TestClient(create_app(engine)) as c:
        yield c


def make_truck(client: TestClient, plate: str = "AB-123", capacity: float = 1000) -> dict[str, Any]:
    r = client.post("/trucks", json={"plate": plate, "capacityKg": capacity})
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def make_shipment(client: TestClient, truck_id: str, ref: str = "S-1") -> dict[str, Any]:
    r = client.post(
        "/shipments",
        json={"reference": ref, "origin": "Ghent", "destination": "Lyon", "truckId": truck_id},
    )
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def add_package(client: TestClient, shipment_id: str, weight: float = 10, fragile: bool = False) -> Any:
    r = client.post(
        "/packages",
        json={
            "shipmentId": shipment_id,
            "label": "Box",
            "weightKg": weight,
            "lengthCm": 100,
            "widthCm": 50,
            "heightCm": 20,
            "fragile": fragile,
        },
    )
    assert r.status_code == 201, r.text
    return r.json()


def test_truck_crud_and_errors(client: TestClient) -> None:
    t = make_truck(client)
    assert t["status"] == "available" and t["shipmentCount"] == 0 and t["capacityKg"] == 1000
    assert client.post("/trucks", json={"plate": "AB-123", "capacityKg": 5}).status_code == 409
    r = client.post("/trucks", json={"plate": "X", "capacityKg": 0})
    assert r.status_code == 400 and "error" in r.json()
    assert client.post("/trucks", json={"capacityKg": 3}).status_code == 400
    assert client.get("/trucks/nope").status_code == 404
    assert client.get("/nowhere").json()["error"]
    r = client.patch(f"/trucks/{t['id']}", json={"status": "on-route", "capacityKg": 2000})
    assert r.status_code == 200 and r.json()["status"] == "available" and r.json()["capacityKg"] == 2000
    assert client.post(f"/trucks/{t['id']}/release").status_code == 409
    assert client.post(f"/trucks/{t['id']}/service").json()["status"] == "maintenance"
    assert client.post(f"/trucks/{t['id']}/service").status_code == 409
    assert client.get("/trucks?status=maintenance").json()[0]["id"] == t["id"]
    assert client.post(f"/trucks/{t['id']}/release").json()["status"] == "available"
    assert client.delete(f"/trucks/{t['id']}").status_code == 204
    assert client.get(f"/trucks/{t['id']}").status_code == 404


def test_shipment_lifecycle(client: TestClient) -> None:
    t = make_truck(client, capacity=25)
    assert client.post("/shipments", json={"reference": "S", "origin": "a", "destination": "b",
                                           "truckId": "nope"}).status_code == 400
    s = make_shipment(client, t["id"])
    assert s["priority"] == "standard" and s["status"] == "planned" and s["packageCount"] == 0
    assert make_shipment(client, t["id"], "S-2")["truckId"] == t["id"]
    assert client.post("/shipments", json={"reference": "S-1", "origin": "a", "destination": "b",
                                           "truckId": t["id"]}).status_code == 409
    assert client.delete(f"/trucks/{t['id']}").status_code == 409
    assert client.get(f"/trucks/{t['id']}").json()["shipmentCount"] == 2

    assert client.post(f"/shipments/{s['id']}/load").status_code == 409
    add_package(client, s["id"], 10, True)
    p = add_package(client, s["id"], 20)
    assert p["volumeM3"] == 0.1
    s2 = client.get(f"/shipments/{s['id']}").json()
    assert s2["packageCount"] == 2 and s2["fragileCount"] == 1 and s2["totalWeightKg"] == 30
    assert s2["totalVolumeM3"] == 0.2
    assert client.post(f"/shipments/{s['id']}/load").json()["status"] == "loading"
    assert client.post(f"/shipments/{s['id']}/depart").status_code == 409  # too heavy
    assert client.patch(f"/packages/{p['id']}", json={"weightKg": 5}).status_code == 200
    r = client.post(f"/shipments/{s['id']}/depart")
    assert r.status_code == 200 and r.json()["status"] == "in-transit"
    assert client.get(f"/trucks/{t['id']}").json()["status"] == "on-route"
    assert client.post(f"/trucks/{t['id']}/service").status_code == 409
    assert client.delete(f"/packages/{p['id']}").status_code == 409
    assert client.post(f"/shipments/{s['id']}/cancel").status_code == 409
    assert client.post(f"/shipments/{s['id']}/refuse").json()["status"] == "refused"
    assert client.get(f"/trucks/{t['id']}").json()["status"] == "available"

    page = client.get("/shipments?limit=1&offset=1").json()
    assert page["total"] == 2 and len(page["items"]) == 1
    assert client.get("/shipments?status=refused").json()["total"] == 1
    assert client.get("/shipments?limit=abc").status_code == 400
    assert len(client.get("/packages?fragile=true").json()) == 1
    assert len(client.get(f"/shipments/{s['id']}/packages").json()) == 2
    assert client.get("/shipments/nope/packages").status_code == 404
    assert client.delete(f"/shipments/{s['id']}").status_code == 204
    assert client.get(f"/packages?shipmentId={s['id']}").json() == []


def test_root_redirects(client: TestClient) -> None:
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (301, 302, 307, 308) and r.headers["location"] == "/ui/"


def test_ui_routes(client: TestClient) -> None:
    from server.app import DIST

    if not (DIST / "index.html").is_file():
        pytest.skip("UI not built")
    for path in ("/ui/", "/ui/shipments/new", "/ui/trucks/abc/edit"):
        r = client.get(path)
        assert r.status_code == 200 and '<div id="root">' in r.text
    assert client.get("/ui/missing.js").status_code == 404
    assert client.get("/ui/../server/app.py").status_code == 404


def test_bad_input(client: TestClient) -> None:
    t = make_truck(client)
    assert client.post("/trucks", json={"plate": 1, "capacityKg": 5}).status_code == 400
    assert client.post("/trucks", content=b"{not json", headers={"content-type": "application/json"}).json()[
        "error"
    ]
    assert client.patch(f"/trucks/{t['id']}", json={"plate": None}).status_code == 400
    s = make_shipment(client, t["id"])
    r = client.post("/shipments", json={"reference": "Z", "origin": "a", "destination": "b",
                                        "truckId": t["id"], "priority": "rush"})
    assert r.status_code == 400
    assert client.post("/packages", json={"shipmentId": "nope", "label": "x", "weightKg": 1, "lengthCm": 1,
                                          "widthCm": 1, "heightCm": 1}).status_code == 400
    assert client.post("/packages", json={"shipmentId": s["id"], "label": "x", "weightKg": "1",
                                          "lengthCm": 1, "widthCm": 1, "heightCm": 1}).status_code == 400
    assert client.get("/packages?fragile=maybe").status_code == 400
    client.post(f"/trucks/{t['id']}/service")
    r = client.post("/shipments", json={"reference": "Z", "origin": "a", "destination": "b", "truckId": t["id"]})
    assert r.status_code == 409


def test_file_database_survives_restart(tmp_path: Any) -> None:
    path = str(tmp_path / "desk.db")
    for expected in (1, 2):
        engine = make_engine(path)
        migrate(engine)
        with TestClient(create_app(engine)) as c:
            make_truck(c, plate=f"F-{expected}")
            assert len(c.get("/trucks").json()) == expected
        engine.dispose()


def test_concurrent_requests(client: TestClient) -> None:
    from concurrent.futures import ThreadPoolExecutor

    def create(i: int) -> int:
        return client.post("/trucks", json={"plate": f"P-{i}", "capacityKg": 100}).status_code

    with ThreadPoolExecutor(max_workers=8) as pool:
        codes = list(pool.map(create, range(24)))
    assert codes == [201] * 24
    assert len(client.get("/trucks").json()) == 24
