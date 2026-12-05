from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app

VAN: dict[str, object] = {"plate": "AB-123-CD", "make": "Ford Transit", "fuel": "diesel", "tankLitres": 80}


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app("sqlite://")) as test_client:
        yield test_client


def make_van(client: TestClient, **changes: object) -> dict[str, Any]:
    body: dict[str, object] = {**VAN, **changes}
    res = client.post("/vans", json=body)
    assert res.status_code == 201, res.text
    created = res.json()
    assert isinstance(created, dict)
    return created


def reading(van_id: str, **changes: object) -> dict[str, object]:
    body: dict[str, object] = {
        "vanId": van_id,
        "readAt": "2026-03-02T07:45:00Z",
        "odometerKm": 1000,
        "litres": 40,
        "cost": 61.5,
        "driver": "Ada Park",
    }
    body.update(changes)
    return body


def test_van_totals_follow_its_readings(client: TestClient) -> None:
    van = make_van(client)
    assert van["odometerKm"] is None and van["readingCount"] == 0
    res = client.post("/readings", json=reading(van["id"]))
    assert res.status_code == 201, res.text
    assert res.json()["readAt"] == "2026-03-02T07:45:00Z"
    got = client.get(f"/vans/{van['id']}").json()
    assert got["odometerKm"] == 1000
    assert got["readingCount"] == 1
    assert got["litresTotal"] == 40
    assert got["costTotal"] == 61.5


def test_odometer_only_goes_up(client: TestClient) -> None:
    van = make_van(client)
    first = client.post("/readings", json=reading(van["id"])).json()
    assert client.post("/readings", json=reading(van["id"], readAt="2026-03-03T07:00:00Z", odometerKm=900,
                                                 litres=None, cost=None)).status_code == 409
    later = reading(van["id"], readAt="2026-03-03T07:00:00Z", odometerKm=1200, litres=None, cost=None)
    assert client.post("/readings", json=later).status_code == 201
    # An earlier reading may not show more than a later one, also when edited.
    res = client.patch(f"/readings/{first['id']}", json={"odometerKm": 1300})
    assert res.status_code == 409, res.text
    assert client.delete(f"/readings/{first['id']}").status_code == 204


def test_fill_up_rules(client: TestClient) -> None:
    diesel = make_van(client)
    assert client.post("/readings", json=reading(diesel["id"], litres=81)).status_code == 409
    assert client.post("/readings", json=reading(diesel["id"], cost=None)).status_code == 400
    assert make_van(client, plate="EV-1", fuel="electric", tankLitres=None)
    electric = client.get("/vans?fuel=electric").json()[0]
    assert client.post("/readings", json=reading(electric["id"])).status_code == 409
    assert client.post("/vans", json={**VAN, "plate": "XX-1", "tankLitres": 50, "fuel": "electric"}).status_code == 400
    assert client.post("/vans", json={**VAN, "plate": "XX-2", "tankLitres": None}).status_code == 400


def test_plates_and_removal(client: TestClient) -> None:
    van = make_van(client)
    assert client.post("/vans", json=VAN).status_code == 409
    assert client.post("/vans", json={**VAN, "plate": "ab-1"}).status_code == 400
    client.post("/readings", json=reading(van["id"]))
    assert client.delete(f"/vans/{van['id']}").status_code == 409
    assert client.get("/vans/nope").json()["error"]


def test_times_need_a_zone_and_not_the_future(client: TestClient) -> None:
    van = make_van(client)
    assert client.post("/readings", json=reading(van["id"], readAt="2026-03-02T07:45:00")).status_code == 400
    assert client.post("/readings", json=reading(van["id"], readAt="2999-01-01T00:00:00Z")).status_code == 400
    res = client.post("/readings", json=reading(van["id"], readAt="2026-03-02T08:45:00+01:00"))
    assert res.status_code == 201
    assert res.json()["readAt"] == "2026-03-02T07:45:00Z"


def test_import_is_all_or_nothing(client: TestClient) -> None:
    van = make_van(client)
    header = "plate,readAt,odometerKm,litres,cost,driver\n"
    bad = header + (
        "AB-123-CD,2026-03-02T07:45:00Z,1000,40,61.5,Ada Park\n"
        "AB-123-CD,2026-03-03T07:45:00Z,900,,,Ada Park\n"
    )
    res = client.post("/readings/import", content=bad, headers={"Content-Type": "text/csv"})
    assert res.status_code == 400
    assert res.json()["error"].startswith("line 3:")
    assert client.get("/readings").json()["total"] == 0

    good = header + (
        "AB-123-CD,2026-03-02T07:45:00Z,1000,40,61.5,Ada Park\n"
        "AB-123-CD,2026-03-03T07:45:00Z,1100,,,Ada Park\n"
    )
    res = client.post("/readings/import", content=good, headers={"Content-Type": "text/csv"})
    assert res.status_code == 201
    assert res.json() == {"imported": 2}
    assert client.get(f"/vans/{van['id']}/readings").json()[1]["odometerKm"] == 1100


def test_list_filters_and_paging(client: TestClient) -> None:
    van = make_van(client)
    for day, odo, driver in [(2, 1000, "Ada Park"), (3, 1100, "Ben Cole"), (4, 1200, "Ada Park")]:
        res = client.post("/readings", json=reading(van["id"], readAt=f"2026-03-0{day}T07:00:00Z",
                                                    odometerKm=odo, driver=driver))
        assert res.status_code == 201, res.text
    page = client.get("/readings", params={"limit": 2, "offset": 0}).json()
    assert page["total"] == 3 and len(page["items"]) == 2
    assert page["items"][0]["odometerKm"] == 1000
    ada = client.get("/readings", params={"driver": "Ada Park"}).json()
    assert ada["total"] == 2
    ranged = client.get("/readings", params={"odometerKm.gte": 1100, "odometerKm.lte": 1200}).json()
    assert ranged["total"] == 2


def test_errors_are_json(client: TestClient) -> None:
    res = client.get("/no-such-route")
    assert res.status_code == 404 and "error" in res.json()
    res = client.post("/vans", content="{not json", headers={"Content-Type": "application/json"})
    assert res.status_code == 400 and "error" in res.json()
    res = client.get("/", follow_redirects=False)
    assert res.status_code in (302, 307) and res.headers["location"] == "/ui/"
