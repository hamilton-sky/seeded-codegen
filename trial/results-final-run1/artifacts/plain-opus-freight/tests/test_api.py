from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine


@pytest.fixture()
def client() -> Iterator[TestClient]:
    with TestClient(create_app(make_engine())) as c:
        yield c


def truck(c: TestClient, plate: str = "AB-123", cap: float = 1000) -> dict[str, Any]:
    r = c.post("/trucks", json={"plate": plate, "capacityKg": cap})
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    return data


def shipment(c: TestClient, truck_id: str, ref: str = "S-1", **extra: Any) -> dict[str, Any]:
    body = {"reference": ref, "origin": "Leeds", "destination": "York", "truckId": truck_id, **extra}
    r = c.post("/shipments", json=body)
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    return data


def package(c: TestClient, shipment_id: str, weight: float = 10, **extra: Any) -> dict[str, Any]:
    body = {
        "shipmentId": shipment_id,
        "label": "Box",
        "weightKg": weight,
        "lengthCm": 50,
        "widthCm": 40,
        "heightCm": 30,
        **extra,
    }
    r = c.post("/packages", json=body)
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    return data


def test_redirect_and_errors(client: TestClient) -> None:
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307) and r.headers["location"] == "/ui/"
    assert client.get("/trucks/nope").status_code == 404
    assert "error" in client.get("/nowhere").json()
    r = client.post("/trucks", json={"plate": "X"})
    assert r.status_code == 400 and "error" in r.json()
    r = client.post("/trucks", json={"plate": "X", "capacityKg": "lots"})
    assert r.status_code == 400


def test_truck_rules(client: TestClient) -> None:
    t = truck(client)
    assert t["status"] == "available" and t["shipmentCount"] == 0 and t["capacityKg"] == 1000
    assert client.post("/trucks", json={"plate": "AB-123", "capacityKg": 5}).status_code == 409
    r = client.patch(f"/trucks/{t['id']}", json={"status": "on-route", "capacityKg": 1200})
    assert r.status_code == 200 and r.json()["status"] == "available" and r.json()["capacityKg"] == 1200
    assert client.post(f"/trucks/{t['id']}/release").status_code == 409
    assert client.post(f"/trucks/{t['id']}/service").json()["status"] == "maintenance"
    assert client.get("/trucks?status=maintenance").json()[0]["id"] == t["id"]
    assert client.post("/shipments", json={
        "reference": "R", "origin": "a", "destination": "b", "truckId": t["id"]}).status_code == 409
    assert client.post(f"/trucks/{t['id']}/release").json()["status"] == "available"
    s = shipment(client, t["id"])
    assert client.get(f"/trucks/{t['id']}").json()["shipmentCount"] == 1
    assert client.delete(f"/trucks/{t['id']}").status_code == 409
    assert client.get(f"/trucks/{t['id']}/shipments").json()[0]["id"] == s["id"]
    assert client.get("/trucks/nope/shipments").status_code == 404
    t2 = truck(client, "ZZ-1")
    assert client.delete(f"/trucks/{t2['id']}").status_code == 204


def test_shipment_lifecycle(client: TestClient) -> None:
    t = truck(client, cap=25)
    assert client.post("/shipments", json={
        "reference": "R", "origin": "a", "destination": "b", "truckId": "nope"}).status_code == 400
    s = shipment(client, t["id"])
    assert s["priority"] == "standard" and s["status"] == "planned" and s["packageCount"] == 0
    assert client.post(f"/shipments/{s['id']}/load").status_code == 409
    p = package(client, s["id"], fragile=True)
    assert p["fragile"] is True and p["volumeM3"] == 0.06
    package(client, s["id"], weight=20)
    got = client.get(f"/shipments/{s['id']}").json()
    assert got["packageCount"] == 2 and got["fragileCount"] == 1
    assert got["totalWeightKg"] == 30 and got["totalVolumeM3"] == 0.12
    assert client.post(f"/shipments/{s['id']}/depart").status_code == 409
    assert client.post(f"/shipments/{s['id']}/load").json()["status"] == "loading"
    r = client.post(f"/shipments/{s['id']}/depart")
    assert r.status_code == 409  # too heavy
    client.patch(f"/packages/{p['id']}", json={"weightKg": 1})
    r = client.post(f"/shipments/{s['id']}/depart")
    assert r.status_code == 200 and r.json()["status"] == "in-transit"
    assert client.get(f"/trucks/{t['id']}").json()["status"] == "on-route"
    assert client.post(f"/trucks/{t['id']}/service").status_code == 409
    assert client.patch(f"/packages/{p['id']}", json={"label": "x"}).status_code == 409
    assert client.delete(f"/packages/{p['id']}").status_code == 409
    assert client.post(f"/shipments/{s['id']}/cancel").status_code == 409
    assert client.post(f"/shipments/{s['id']}/refuse").json()["status"] == "refused"
    assert client.get(f"/trucks/{t['id']}").json()["status"] == "available"
    assert client.post(f"/shipments/{s['id']}/deliver").status_code == 409


def test_second_shipment_waits_for_truck(client: TestClient) -> None:
    t = truck(client)
    a, b = shipment(client, t["id"], "A"), shipment(client, t["id"], "B")
    for s in (a, b):
        package(client, s["id"])
        client.post(f"/shipments/{s['id']}/load")
    assert client.post(f"/shipments/{a['id']}/depart").status_code == 200
    assert client.post(f"/shipments/{b['id']}/depart").status_code == 409
    assert client.post(f"/shipments/{a['id']}/deliver").json()["status"] == "delivered"
    assert client.post(f"/shipments/{b['id']}/depart").status_code == 200


def test_pagination_filters_and_cascade(client: TestClient) -> None:
    t = truck(client)
    ids = [shipment(client, t["id"], f"S-{i}", priority="express" if i % 2 else "standard")["id"]
           for i in range(20)]
    page = client.get("/shipments").json()
    assert page["total"] == 20 and len(page["items"]) == 15
    assert len(client.get("/shipments?limit=5&offset=18").json()["items"]) == 2
    assert client.get("/shipments?priority=express").json()["total"] == 10
    assert client.get(f"/shipments?truckId={t['id']}&destination=York").json()["total"] == 20
    assert client.get("/shipments?destination=Paris").json()["total"] == 0
    assert client.post("/shipments", json={"reference": "S-1", "origin": "a", "destination": "b",
                                           "truckId": t["id"]}).status_code == 409
    p = package(client, ids[0])
    package(client, ids[0], fragile=True)
    assert len(client.get("/packages?fragile=true").json()) == 1
    assert len(client.get(f"/packages?shipmentId={ids[0]}&fragile=false").json()) == 1
    assert client.post(f"/shipments/{ids[0]}/cancel").json()["status"] == "cancelled"
    assert client.delete(f"/shipments/{ids[0]}").status_code == 204
    assert client.get(f"/packages/{p['id']}").status_code == 404
    assert client.get(f"/shipments/{ids[0]}/packages").status_code == 404
