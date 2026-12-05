from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine


@pytest.fixture
def client() -> Iterator[TestClient]:
    app = create_app(make_engine(""))
    with TestClient(app) as c:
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
    s = sample(client, number="X", status="disposed", handlingCount=9)
    assert s["number"].startswith("S-") and s["number"].endswith("-00001")
    assert s["collectedAt"] == "2026-11-30T14:05:00Z"
    assert s["status"] == "received"
    assert s["archivedAt"] is None
    assert s["handlingCount"] == 0
    assert s["temperature"] == -20
    assert client.get(f"/samples/{s['id']}").json() == s
    assert sample(client)["number"].endswith("-00002")


@pytest.mark.parametrize(
    "over",
    [
        {"temperature": 8},
        {"temperature": -91},
        {"temperature": "cold"},
        {"location": ""},
        {"location": "x" * 61},
        {"kind": "air"},
        {"collectedAt": "2026-11-30T14:05:00"},
        {"collectedAt": "2999-01-01T00:00:00Z"},
        {"notes": "n" * 4001},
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
    assert "error" in res.json()


def test_unknown(client: TestClient) -> None:
    assert client.get("/samples/nope").status_code == 404
    assert client.get("/handlings/nope").json()["error"]
    assert client.get("/samples/nope/handlings").status_code == 404
    assert client.post("/samples/nope/start").status_code == 404


def test_moves_and_archive(client: TestClient) -> None:
    s = sample(client)
    sid = s["id"]
    assert client.post(f"/samples/{sid}/report").status_code == 409
    assert client.post(f"/samples/{sid}/start").json()["status"] == "in-analysis"
    assert client.post(f"/samples/{sid}/dispose").status_code == 409
    assert client.post(f"/samples/{sid}/report").json()["status"] == "reported"
    archived = client.post(f"/samples/{sid}/archive").json()
    assert archived["archivedAt"].endswith("Z")
    assert client.patch(f"/samples/{sid}", json={"location": "B"}).status_code == 409
    assert client.post(f"/samples/{sid}/dispose").status_code == 409
    assert client.get("/samples").json()["total"] == 0
    assert client.get("/samples?archived=include").json()["total"] == 1
    assert client.post(f"/samples/{sid}/restore").json()["archivedAt"] is None
    assert client.post(f"/samples/{sid}/dispose").json()["status"] == "disposed"
    assert client.post(f"/samples/{sid}/start").status_code == 409


def test_handlings(client: TestClient) -> None:
    s = sample(client)
    sid = s["id"]
    base = {"sampleId": sid, "handledBy": "Ada", "step": "received"}
    late = client.post("/handlings", json={**base, "handledAt": "2026-12-01T10:00:00Z"})
    early = client.post("/handlings", json={**base, "handledAt": "2026-11-30T14:30:00Z"})
    assert late.status_code == 201 and early.status_code == 201
    before = client.post("/handlings", json={**base, "handledAt": "2026-11-30T14:00:00Z"})
    assert before.status_code == 409
    unknown = client.post("/handlings", json={**base, "sampleId": "nope", "handledAt": "2026-12-01T10:00:00Z"})
    assert unknown.status_code == 400
    log = client.get(f"/samples/{sid}/handlings").json()["items"]
    assert [h["id"] for h in log] == [early.json()["id"], late.json()["id"]]
    assert client.get(f"/samples/{sid}").json()["handlingCount"] == 2
    assert client.get("/handlings?handledBy=Ada").json()["total"] == 2
    assert client.get("/handlings?handledBy=Bob").json()["total"] == 0
    assert client.delete(f"/handlings/{late.json()['id']}").status_code in (404, 405)


def test_search_and_filters(client: TestClient) -> None:
    sample(client, location="Shelf Nine", collectedAt="2026-01-01T00:00:00Z")
    sample(client, kind="soil", notes="From the RIVER bank", collectedAt="2026-06-01T00:00:00Z")
    items = client.get("/samples").json()["items"]
    assert [i["kind"] for i in items] == ["soil", "blood"]
    assert client.get("/samples?q=river").json()["total"] == 1
    assert client.get("/samples?q=nine").json()["total"] == 1
    assert client.get("/samples?kind=soil").json()["total"] == 1
    got = client.get("/samples", params={"collectedAt.gte": "2026-03-01T00:00:00Z"}).json()
    assert got["total"] == 1
    assert client.get("/samples?limit=1&offset=1").json()["items"][0]["kind"] == "blood"


def test_root_redirect(client: TestClient) -> None:
    res = client.get("/", follow_redirects=False)
    assert res.status_code in (302, 307)
    assert res.headers["location"] == "/ui/"
