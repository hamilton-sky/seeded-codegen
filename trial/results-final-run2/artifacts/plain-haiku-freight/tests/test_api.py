"""The rules of the desk, checked over HTTP."""

from typing import Any

from fastapi.testclient import TestClient


def make_truck(client: TestClient, plate: str = "AB-123", capacity: float = 1000) -> dict[str, Any]:
    response = client.post("/trucks", json={"plate": plate, "capacityKg": capacity, "status": "on-route"})
    assert response.status_code == 201
    body: dict[str, Any] = response.json()
    return body


def make_shipment(client: TestClient, truck_id: str, reference: str = "REF-1") -> dict[str, Any]:
    response = client.post(
        "/shipments",
        json={"reference": reference, "origin": "Leeds", "destination": "York", "truckId": truck_id},
    )
    assert response.status_code == 201
    body: dict[str, Any] = response.json()
    return body


def make_package(client: TestClient, shipment_id: str, weight: float = 100, fragile: bool | None = None) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "shipmentId": shipment_id,
        "label": "box",
        "weightKg": weight,
        "lengthCm": 100,
        "widthCm": 50,
        "heightCm": 40,
    }
    if fragile is not None:
        payload["fragile"] = fragile
    response = client.post("/packages", json=payload)
    assert response.status_code == 201
    body: dict[str, Any] = response.json()
    return body


def test_new_truck_is_free_and_status_is_set_by_server(client: TestClient) -> None:
    truck = make_truck(client)
    assert truck["status"] == "available"
    assert truck["shipmentCount"] == 0


def test_duplicate_plate_is_refused(client: TestClient) -> None:
    make_truck(client, plate="ZZ-1")
    response = client.post("/trucks", json={"plate": "ZZ-1", "capacityKg": 5})
    assert response.status_code == 409
    assert "error" in response.json()


def test_workshop_moves(client: TestClient) -> None:
    truck = make_truck(client)
    serviced = client.post(f"/trucks/{truck['id']}/service")
    assert serviced.status_code == 200
    assert serviced.json()["status"] == "maintenance"
    assert client.post(f"/trucks/{truck['id']}/service").status_code == 409
    released = client.post(f"/trucks/{truck['id']}/release")
    assert released.json()["status"] == "available"


def test_truck_with_shipments_cannot_be_removed(client: TestClient) -> None:
    truck = make_truck(client)
    make_shipment(client, truck["id"])
    assert client.delete(f"/trucks/{truck['id']}").status_code == 409


def test_shipment_lifecycle_and_truck_state(client: TestClient) -> None:
    truck = make_truck(client, capacity=500)
    shipment = make_shipment(client, truck["id"])
    assert client.post(f"/shipments/{shipment['id']}/load").status_code == 409  # no packages yet
    make_package(client, shipment["id"], weight=200)
    loaded = client.post(f"/shipments/{shipment['id']}/load").json()
    assert loaded["status"] == "loading"
    departed = client.post(f"/shipments/{shipment['id']}/depart")
    assert departed.status_code == 200
    assert departed.json()["status"] == "in-transit"
    assert client.get(f"/trucks/{truck['id']}").json()["status"] == "on-route"
    delivered = client.post(f"/shipments/{shipment['id']}/deliver").json()
    assert delivered["status"] == "delivered"
    assert client.get(f"/trucks/{truck['id']}").json()["status"] == "available"


def test_overweight_load_cannot_depart(client: TestClient) -> None:
    truck = make_truck(client, capacity=100)
    shipment = make_shipment(client, truck["id"])
    make_package(client, shipment["id"], weight=150)
    client.post(f"/shipments/{shipment['id']}/load")
    response = client.post(f"/shipments/{shipment['id']}/depart")
    assert response.status_code == 409


def test_workshop_truck_takes_no_new_shipments(client: TestClient) -> None:
    truck = make_truck(client)
    client.post(f"/trucks/{truck['id']}/service")
    response = client.post(
        "/shipments",
        json={"reference": "REF-9", "origin": "A", "destination": "B", "truckId": truck["id"]},
    )
    assert response.status_code == 409


def test_cancel_only_before_leaving(client: TestClient) -> None:
    truck = make_truck(client)
    shipment = make_shipment(client, truck["id"])
    assert client.post(f"/shipments/{shipment['id']}/cancel").json()["status"] == "cancelled"
    other = make_shipment(client, truck["id"], reference="REF-2")
    make_package(client, other["id"])
    client.post(f"/shipments/{other['id']}/load")
    client.post(f"/shipments/{other['id']}/depart")
    assert client.post(f"/shipments/{other['id']}/cancel").status_code == 409


def test_packages_are_frozen_after_departure(client: TestClient) -> None:
    truck = make_truck(client)
    shipment = make_shipment(client, truck["id"])
    package = make_package(client, shipment["id"], weight=10)
    client.post(f"/shipments/{shipment['id']}/load")
    client.post(f"/shipments/{shipment['id']}/depart")
    response = client.patch(f"/packages/{package['id']}", json={"weightKg": 20})
    assert response.status_code == 409


def test_package_volume_and_shipment_totals(client: TestClient) -> None:
    truck = make_truck(client)
    shipment = make_shipment(client, truck["id"])
    make_package(client, shipment["id"], weight=10, fragile=True)
    make_package(client, shipment["id"], weight=5)
    packages = client.get(f"/shipments/{shipment['id']}/packages").json()
    assert packages[0]["volumeM3"] == 0.2
    assert packages[0]["fragile"] is True
    assert packages[1]["fragile"] is False
    fresh = client.get(f"/shipments/{shipment['id']}").json()
    assert fresh["packageCount"] == 2
    assert fresh["fragileCount"] == 1
    assert fresh["totalWeightKg"] == 15
    assert fresh["totalVolumeM3"] == 0.4


def test_shipments_are_paged_and_filtered(client: TestClient) -> None:
    truck = make_truck(client)
    for index in range(16):
        make_shipment(client, truck["id"], reference=f"R-{index}")
    first = client.get("/shipments").json()
    assert first["total"] == 16
    assert len(first["items"]) == 15
    second = client.get("/shipments?offset=15").json()
    assert len(second["items"]) == 1
    by_truck = client.get(f"/shipments?truckId={truck['id']}&priority=standard").json()
    assert by_truck["total"] == 16


def test_packages_filter_by_fragile(client: TestClient) -> None:
    truck = make_truck(client)
    shipment = make_shipment(client, truck["id"])
    make_package(client, shipment["id"], fragile=True)
    make_package(client, shipment["id"], fragile=False)
    assert len(client.get("/packages?fragile=true").json()) == 1
    assert len(client.get(f"/packages?shipmentId={shipment['id']}").json()) == 2


def test_errors_are_json(client: TestClient) -> None:
    missing = client.get("/trucks/nope")
    assert missing.status_code == 404
    assert "error" in missing.json()
    bad = client.post("/trucks", json={"plate": "X"})
    assert bad.status_code == 400
    assert "error" in bad.json()
    assert client.get("/no-such-route").status_code == 404


def test_root_redirects_to_ui(client: TestClient) -> None:
    response = client.get("/", follow_redirects=False)
    assert response.status_code == 307
    assert response.headers["location"] == "/ui/"
