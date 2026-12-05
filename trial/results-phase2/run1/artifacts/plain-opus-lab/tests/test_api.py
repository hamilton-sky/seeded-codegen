from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app()) as c:
        yield c


def make_sample(client: TestClient, **overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "kind": "blood",
        "collectedAt": "2026-11-30T15:05:00+01:00",
        "location": "Freezer A",
        "temperature": -20,
        "notes": "Clinic North batch",
    }
    body.update(overrides)
    res = client.post("/samples", json=body)
    assert res.status_code == 201, res.text
    data: dict[str, Any] = res.json()
    return data


def test_create_and_read(client: TestClient) -> None:
    s = make_sample(client, number="X", status="reported", handlingCount=9)
    assert s["number"].startswith("S-") and s["number"].endswith("-00001")
    assert s["collectedAt"] == "2026-11-30T14:05:00Z"
    assert s["status"] == "received"
    assert s["archivedAt"] is None
    assert s["handlingCount"] == 0
    second = make_sample(client)
    assert second["number"].endswith("-00002")
    assert client.get(f"/samples/{s['id']}").json() == s
    assert client.get("/samples/nope").status_code == 404
    assert client.get("/samples/nope").json()["error"]


@pytest.mark.parametrize(
    "override",
    [
        {"temperature": 8},
        {"temperature": -90.5},
        {"temperature": "4"},
        {"kind": "urine"},
        {"location": ""},
        {"location": "x" * 61},
        {"notes": "x" * 4001},
        {"collectedAt": "2026-11-30T14:05:00"},
        {"collectedAt": "2999-01-01T00:00:00Z"},
        {"collectedAt": None},
    ],
)
def test_create_rejects(client: TestClient, override: dict[str, Any]) -> None:
    body: dict[str, Any] = {
        "kind": "soil",
        "collectedAt": "2026-11-30T14:05:00Z",
        "location": "Shelf 2",
        "temperature": 4,
    }
    body.update(override)
    res = client.post("/samples", json=body)
    assert res.status_code == 400
    assert isinstance(res.json()["error"], str)


def test_temperature_bounds(client: TestClient) -> None:
    assert make_sample(client, temperature=-90)["temperature"] == -90
    assert make_sample(client, temperature=7.9)["temperature"] == 7.9


def test_moves_and_archive(client: TestClient) -> None:
    s = make_sample(client)
    sid = s["id"]
    assert client.post(f"/samples/{sid}/report").status_code == 409
    assert client.post(f"/samples/{sid}/start").json()["status"] == "in-analysis"
    assert client.post(f"/samples/{sid}/dispose").status_code == 409
    assert client.post(f"/samples/{sid}/archive").status_code == 409
    assert client.post(f"/samples/{sid}/report").json()["status"] == "reported"
    archived = client.post(f"/samples/{sid}/archive").json()
    assert archived["archivedAt"].endswith("Z")
    assert client.patch(f"/samples/{sid}", json={"location": "B"}).status_code == 409
    assert client.post(f"/samples/{sid}/dispose").status_code == 409
    assert client.get("/samples").json()["total"] == 0
    assert client.get("/samples?archived=include").json()["total"] == 1
    entry = {"sampleId": sid, "handledBy": "Ana", "handledAt": "2026-12-01T10:00:00Z",
             "step": "moved"}
    assert client.post("/handlings", json=entry).status_code == 409
    assert client.post(f"/samples/{sid}/restore").json()["archivedAt"] is None
    assert client.post(f"/samples/{sid}/dispose").json()["status"] == "disposed"
    assert client.post("/samples/nope/start").status_code == 404


def test_patch(client: TestClient) -> None:
    s = make_sample(client)
    res = client.patch(f"/samples/{s['id']}", json={"temperature": 2, "notes": None})
    assert res.status_code == 200
    assert res.json()["temperature"] == 2 and res.json()["notes"] is None
    assert client.patch(f"/samples/{s['id']}", json={"temperature": 9}).status_code == 400
    assert client.patch("/samples/nope", json={}).status_code == 404


def test_handlings(client: TestClient) -> None:
    s = make_sample(client)
    base = {"sampleId": s["id"], "handledBy": "Ana Silva", "step": "received"}
    later = client.post("/handlings", json={**base, "handledAt": "2026-12-02T09:00:00Z"})
    assert later.status_code == 201
    earlier = client.post(
        "/handlings", json={**base, "handledBy": "Bo", "handledAt": "2026-12-01T09:00:00+02:00"}
    )
    assert earlier.json()["handledAt"] == "2026-12-01T07:00:00Z"
    before = client.post("/handlings", json={**base, "handledAt": "2026-11-01T09:00:00Z"})
    assert before.status_code == 409
    unknown = client.post(
        "/handlings", json={**base, "sampleId": "nope", "handledAt": "2026-12-01T09:00:00Z"}
    )
    assert unknown.status_code == 400
    short = client.post("/handlings", json={**base, "handledBy": "A",
                                            "handledAt": "2026-12-01T09:00:00Z"})
    assert short.status_code == 400
    log = client.get(f"/samples/{s['id']}/handlings").json()["items"]
    assert [h["handledBy"] for h in log] == ["Bo", "Ana Silva"]
    assert client.get(f"/samples/{s['id']}").json()["handlingCount"] == 2
    found = client.get("/handlings?handledBy=Bo").json()["items"]
    assert len(found) == 1
    hid = later.json()["id"]
    assert client.get(f"/handlings/{hid}").status_code == 200
    assert client.get("/handlings/nope").status_code == 404
    assert client.patch(f"/handlings/{hid}", json={}).status_code == 405
    assert client.delete(f"/handlings/{hid}").status_code == 405
    assert client.get("/samples/nope/handlings").status_code == 404


def test_search_and_filters(client: TestClient) -> None:
    a = make_sample(client, kind="water", location="Fridge 3", notes="River Tees",
                    collectedAt="2026-10-01T00:00:00Z")
    make_sample(client, kind="soil", location="Shelf 1", notes=None,
                collectedAt="2026-11-01T00:00:00Z")
    items = client.get("/samples").json()["items"]
    assert [i["kind"] for i in items] == ["soil", "water"]
    assert client.get("/samples?q=tees").json()["items"][0]["id"] == a["id"]
    assert client.get("/samples?q=FRIDGE").json()["total"] == 1
    assert client.get(f"/samples?q={a['number'].lower()}").json()["total"] == 1
    assert client.get("/samples?kind=soil").json()["total"] == 1
    assert client.get("/samples?status=received").json()["total"] == 2
    res = client.get("/samples", params={"collectedAt.gte": "2026-10-15T00:00:00Z",
                                         "collectedAt.lt": "2026-12-01T00:00:00Z"})
    assert res.json()["total"] == 1
    page = client.get("/samples?limit=1&offset=1").json()
    assert page["total"] == 2 and len(page["items"]) == 1
    assert client.get("/samples?kind=urine").status_code == 400


def test_errors_and_ui(client: TestClient) -> None:
    assert client.post("/samples", content=b"nope").status_code == 400
    assert client.get("/missing").json() == {"error": "not found"}
    res = client.get("/", follow_redirects=False)
    assert res.status_code in (302, 307) and res.headers["location"] == "/ui/"
