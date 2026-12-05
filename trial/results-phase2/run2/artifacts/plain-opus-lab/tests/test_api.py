from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime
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


def sample(client: TestClient, **over: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "kind": "blood",
        "collectedAt": "2026-11-30T15:05:00+01:00",
        "location": "Freezer A",
        "temperature": -20,
    }
    body.update(over)
    res = client.post("/samples", json=body)
    assert res.status_code == 201, res.text
    data: dict[str, Any] = res.json()
    return data


def test_create_and_read(client: TestClient) -> None:
    s = sample(client, number="X", status="reported", notes="Clinic Bravo")
    year = datetime.now(UTC).year
    assert s["number"] == f"S-{year}-00001"
    assert s["collectedAt"] == "2026-11-30T14:05:00Z"
    assert s["status"] == "received"
    assert s["archivedAt"] is None
    assert s["handlingCount"] == 0
    assert s["temperature"] == -20
    assert sample(client)["number"] == f"S-{year}-00002"
    assert client.get(f"/samples/{s['id']}").json() == s
    res = client.get("/samples/nope")
    assert res.status_code == 404 and "error" in res.json()


@pytest.mark.parametrize(
    "over",
    [
        {"temperature": 8},
        {"temperature": -91},
        {"temperature": "5"},
        {"kind": "urine"},
        {"location": ""},
        {"location": "x" * 61},
        {"notes": "x" * 4001},
        {"collectedAt": "2026-11-30T14:05:00"},
        {"collectedAt": "2999-01-01T00:00:00Z"},
    ],
)
def test_bad_sample(client: TestClient, over: dict[str, Any]) -> None:
    body: dict[str, Any] = {
        "kind": "blood",
        "collectedAt": "2026-11-30T14:05:00Z",
        "location": "Freezer A",
        "temperature": 4,
    }
    body.update(over)
    res = client.post("/samples", json=body)
    assert res.status_code == 400
    assert isinstance(res.json()["error"], str)


def test_moves_and_archive(client: TestClient) -> None:
    s = sample(client)
    sid = s["id"]
    assert client.post(f"/samples/{sid}/report").status_code == 409
    assert client.post(f"/samples/{sid}/start").json()["status"] == "in-analysis"
    assert client.post(f"/samples/{sid}/dispose").status_code == 409
    assert client.post(f"/samples/{sid}/archive").status_code == 409
    assert client.post(f"/samples/{sid}/report").json()["status"] == "reported"
    archived = client.post(f"/samples/{sid}/archive").json()
    assert archived["archivedAt"].endswith("Z")
    assert client.get("/samples").json()["total"] == 0
    assert client.get("/samples?archived=include").json()["total"] == 1
    assert client.patch(f"/samples/{sid}", json={"location": "B"}).status_code == 409
    assert client.post(f"/samples/{sid}/dispose").status_code == 409
    assert client.post(f"/samples/{sid}/restore").json()["archivedAt"] is None
    assert client.post(f"/samples/{sid}/dispose").json()["status"] == "disposed"
    assert client.patch(f"/samples/{sid}", json={"location": "B"}).status_code == 409


def test_handlings(client: TestClient) -> None:
    s = sample(client)
    sid = s["id"]
    base = {"sampleId": sid, "handledBy": "Dr. Lee", "step": "received"}
    late = client.post("/handlings", json={**base, "handledAt": "2026-12-01T10:00:00Z"})
    assert late.status_code == 201
    early = client.post("/handlings", json={**base, "handledAt": "2026-11-30T14:30:00+00:00"})
    assert early.status_code == 201
    before = client.post("/handlings", json={**base, "handledAt": "2026-11-30T13:00:00Z"})
    assert before.status_code == 409
    unknown = client.post("/handlings", json={**base, "sampleId": "nope", "handledAt": "2026-12-01T10:00:00Z"})
    assert unknown.status_code == 400
    log = client.get(f"/samples/{sid}/handlings").json()["items"]
    assert [h["id"] for h in log] == [early.json()["id"], late.json()["id"]]
    assert client.get(f"/samples/{sid}").json()["handlingCount"] == 2
    assert client.get("/handlings?handledBy=Dr. Lee").json()["total"] == 2
    assert client.get("/handlings?handledBy=Someone").json()["total"] == 0
    hid = late.json()["id"]
    assert client.get(f"/handlings/{hid}").json()["handledAt"] == "2026-12-01T10:00:00Z"
    assert client.patch(f"/handlings/{hid}", json={}).status_code in (404, 405)
    assert client.delete(f"/handlings/{hid}").status_code in (404, 405)
    assert client.get("/samples/nope/handlings").status_code == 404


def test_search_and_filters(client: TestClient) -> None:
    a = sample(client, kind="water", location="Shelf North", collectedAt="2026-01-01T00:00:00Z")
    b = sample(client, kind="soil", notes="Council POND sample", collectedAt="2026-06-01T00:00:00Z")
    items = client.get("/samples").json()["items"]
    assert [i["id"] for i in items] == [b["id"], a["id"]]
    assert client.get("/samples?q=north").json()["items"][0]["id"] == a["id"]
    assert client.get("/samples?q=pond").json()["items"][0]["id"] == b["id"]
    assert client.get(f"/samples?q={a['number']}").json()["total"] == 1
    assert client.get("/samples?kind=soil").json()["total"] == 1
    assert client.get("/samples?status=received").json()["total"] == 2
    r = client.get("/samples", params={"collectedAt.gte": "2026-03-01T00:00:00Z"}).json()
    assert r["total"] == 1
    r = client.get("/samples", params={"collectedAt.lt": "2026-03-01T00:00:00+00:00"}).json()
    assert r["items"][0]["id"] == a["id"]
    page = client.get("/samples?limit=1&offset=1").json()
    assert page["total"] == 2 and page["items"][0]["id"] == a["id"]


def test_concurrent_creates_get_distinct_numbers(client: TestClient) -> None:
    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(max_workers=8) as pool:
        numbers = list(pool.map(lambda _: sample(client)["number"], range(24)))
    assert len(set(numbers)) == 24


def test_errors_are_json(client: TestClient) -> None:
    res = client.get("/nothing-here")
    assert res.status_code == 404 and "error" in res.json()
    res = client.post("/samples", content=b"not json", headers={"content-type": "application/json"})
    assert res.status_code == 400 and "error" in res.json()
    res = client.get("/", follow_redirects=False)
    assert res.status_code in (302, 307) and res.headers["location"] == "/ui/"
