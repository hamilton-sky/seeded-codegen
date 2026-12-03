"""HTTP tests of the freight desk rules, against a fresh in-memory database per test."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app(":memory:")) as test_client:
        yield test_client


def make_truck(client: TestClient, plate: str = "AB-123", capacity: float = 1000) -> dict[str, Any]:
    r = client.post("/trucks", json={"plate": plate, "capacityKg": capacity, "status": "on-route"})
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def make_shipment(client: TestClient, truck_id: str, reference: str = "REF-1") -> dict[str, Any]:
    r = client.post(
        "/shipments",
        json={"reference": reference, "origin": "Leeds", "destination": "York", "truckId": truck_id},
    )
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def add_package(client: TestClient, shipment_id: str, weight: float = 10, fragile: bool = False) -> dict[str, Any]:
    r = client.post(
        "/packages",
        json={
            "shipmentId": shipment_id,
            "label": "crate",
            "weightKg": weight,
            "lengthCm": 100,
            "widthCm": 50,
            "heightCm": 20,
            "fragile": fragile,
        },
    )
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def test_root_redirects_to_ui(client: TestClient) -> None:
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert r.headers["location"] == "/ui/"


def test_truck_defaults_and_ignored_status(client: TestClient) -> None:
    truck = make_truck(client)
    assert truck["status"] == "available"
    assert truck["shipmentCount"] == 0
    assert truck["capacityKg"] == 1000


def test_truck_validation_and_duplicates(client: TestClient) -> None:
    assert client.post("/trucks", json={"plate": "X"}).status_code == 400
    assert client.post("/trucks", json={"plate": "X", "capacityKg": "12"}).status_code == 400
    assert client.post("/trucks", json={"plate": "X", "capacityKg": 0}).status_code == 400
    make_truck(client, "DUP")
    r = client.post("/trucks", json={"plate": "DUP", "capacityKg": 5})
    assert r.status_code == 409
    assert r.json()["error"]


def test_unknown_ids_are_404_json(client: TestClient) -> None:
    r = client.get("/trucks/nope")
    assert r.status_code == 404
    assert r.json() == {"error": "no such truck"}
    assert client.get("/shipments/nope").status_code == 404
    assert client.get("/trucks/nope/shipments").status_code == 404
    assert client.get("/shipments/nope/packages").status_code == 404
    assert client.get("/nothing-here").json() == {"error": "not found"}


def test_workshop_moves(client: TestClient) -> None:
    truck = make_truck(client)
    r = client.post(f"/trucks/{truck['id']}/service")
    assert r.status_code == 200
    assert r.json()["status"] == "maintenance"
    assert client.post(f"/trucks/{truck['id']}/service").status_code == 409
    r = client.post(f"/trucks/{truck['id']}/release")
    assert r.status_code == 200
    assert r.json()["status"] == "available"
    assert client.post(f"/trucks/{truck['id']}/release").status_code == 409


def test_workshop_truck_takes_no_shipments(client: TestClient) -> None:
    truck = make_truck(client)
    client.post(f"/trucks/{truck['id']}/service")
    r = client.post(
        "/shipments",
        json={"reference": "R", "origin": "a", "destination": "b", "truckId": truck["id"]},
    )
    assert r.status_code == 409


def test_unknown_truck_on_shipment_is_400(client: TestClient) -> None:
    r = client.post(
        "/shipments",
        json={"reference": "R", "origin": "a", "destination": "b", "truckId": "nope"},
    )
    assert r.status_code == 400


def test_truck_with_shipments_cannot_be_removed(client: TestClient) -> None:
    truck = make_truck(client)
    make_shipment(client, truck["id"])
    assert client.delete(f"/trucks/{truck['id']}").status_code == 409
    assert client.get(f"/trucks/{truck['id']}").json()["shipmentCount"] == 1


def test_shipment_lifecycle_and_truck_status(client: TestClient) -> None:
    truck = make_truck(client, capacity=100)
    s1 = make_shipment(client, truck["id"], "R-1")
    assert s1["priority"] == "standard"
    assert s1["status"] == "planned"
    assert client.post(f"/shipments/{s1['id']}/load").status_code == 409  # no packages yet
    add_package(client, s1["id"], weight=40)
    assert client.post(f"/shipments/{s1['id']}/load").json()["status"] == "loading"
    r = client.post(f"/shipments/{s1['id']}/depart")
    assert r.status_code == 200
    assert r.json()["status"] == "in-transit"
    assert client.get(f"/trucks/{truck['id']}").json()["status"] == "on-route"

    s2 = make_shipment(client, truck["id"], "R-2")
    add_package(client, s2["id"], weight=5)
    client.post(f"/shipments/{s2['id']}/load")
    assert client.post(f"/shipments/{s2['id']}/depart").status_code == 409
    assert client.post(f"/shipments/{s1['id']}/cancel").status_code == 409

    assert client.post(f"/shipments/{s1['id']}/deliver").json()["status"] == "delivered"
    assert client.get(f"/trucks/{truck['id']}").json()["status"] == "available"
    assert client.post(f"/shipments/{s1['id']}/refuse").status_code == 409


def test_depart_refused_when_overweight(client: TestClient) -> None:
    truck = make_truck(client, capacity=50)
    s = make_shipment(client, truck["id"])
    add_package(client, s["id"], weight=30)
    add_package(client, s["id"], weight=30)
    client.post(f"/shipments/{s['id']}/load")
    r = client.post(f"/shipments/{s['id']}/depart")
    assert r.status_code == 409
    assert client.get(f"/shipments/{s['id']}").json()["status"] == "loading"


def test_cancel_and_totals(client: TestClient) -> None:
    truck = make_truck(client)
    s = make_shipment(client, truck["id"])
    add_package(client, s["id"], weight=2.5, fragile=True)
    add_package(client, s["id"], weight=1.5)
    got = client.get(f"/shipments/{s['id']}").json()
    assert got["packageCount"] == 2
    assert got["fragileCount"] == 1
    assert got["totalWeightKg"] == 4
    assert got["totalVolumeM3"] == pytest.approx(0.2)
    assert client.post(f"/shipments/{s['id']}/cancel").json()["status"] == "cancelled"
    assert client.post(f"/shipments/{s['id']}/load").status_code == 409


def test_packages_locked_after_leaving(client: TestClient) -> None:
    truck = make_truck(client)
    s = make_shipment(client, truck["id"])
    p = add_package(client, s["id"])
    client.post(f"/shipments/{s['id']}/load")
    client.post(f"/shipments/{s['id']}/depart")
    assert client.delete(f"/packages/{p['id']}").status_code == 409
    assert client.patch(f"/packages/{p['id']}", json={"label": "x"}).status_code == 409
    assert client.post("/packages", json={
        "shipmentId": s["id"], "label": "x", "weightKg": 1,
        "lengthCm": 1, "widthCm": 1, "heightCm": 1,
    }).status_code == 409


def test_shipment_list_paging_and_filters(client: TestClient) -> None:
    truck = make_truck(client)
    for i in range(17):
        make_shipment(client, truck["id"], f"REF-{i}")
    page = client.get("/shipments").json()
    assert page["total"] == 17
    assert len(page["items"]) == 15
    assert len(client.get("/shipments?limit=5&offset=15").json()["items"]) == 2
    assert client.get("/shipments?priority=express").json()["total"] == 0
    assert client.get(f"/shipments?truckId={truck['id']}").json()["total"] == 17
    assert client.get("/shipments?status=planned").json()["total"] == 17
    assert client.get("/shipments?limit=abc").status_code == 400


def test_package_filters_and_children(client: TestClient) -> None:
    truck = make_truck(client)
    s = make_shipment(client, truck["id"])
    add_package(client, s["id"], fragile=True)
    add_package(client, s["id"], fragile=False)
    assert len(client.get("/packages?fragile=true").json()) == 1
    assert len(client.get("/packages?fragile=false").json()) == 1
    assert len(client.get(f"/packages?shipmentId={s['id']}").json()) == 2
    assert len(client.get(f"/shipments/{s['id']}/packages").json()) == 2
    assert len(client.get(f"/trucks/{truck['id']}/shipments").json()) == 1


def test_delete_shipment_removes_packages(client: TestClient) -> None:
    truck = make_truck(client)
    s = make_shipment(client, truck["id"])
    add_package(client, s["id"])
    assert client.delete(f"/shipments/{s['id']}").status_code == 204
    assert client.get("/packages").json() == []
    assert client.get(f"/trucks/{truck['id']}").json()["shipmentCount"] == 0


def test_duplicate_reference_is_409(client: TestClient) -> None:
    truck = make_truck(client)
    make_shipment(client, truck["id"], "SAME")
    r = client.post(
        "/shipments",
        json={"reference": "SAME", "origin": "a", "destination": "b", "truckId": truck["id"]},
    )
    assert r.status_code == 409


def test_invalid_json_body_is_400(client: TestClient) -> None:
    r = client.post("/trucks", content=b"{not json", headers={"content-type": "application/json"})
    assert r.status_code == 400
    assert "error" in r.json()
