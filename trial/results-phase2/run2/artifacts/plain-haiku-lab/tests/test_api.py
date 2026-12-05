"""HTTP tests of the sample register's rules, against an in-memory database."""

import re
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import Database


@pytest.fixture
def client() -> Iterator[TestClient]:
    db = Database("")
    db.migrate()
    with TestClient(create_app(db)) as test_client:
        yield test_client


def sample_body(**changes: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "kind": "blood",
        "collectedAt": "2026-11-30T14:05:00Z",
        "location": "Freezer 3",
        "temperature": -80,
        "notes": "left shelf",
    }
    body.update(changes)
    return body


def make_sample(client: TestClient, **changes: Any) -> dict[str, Any]:
    response = client.post("/samples", json=sample_body(**changes))
    assert response.status_code == 201, response.text
    created: dict[str, Any] = response.json()
    return created


def test_root_redirects_to_ui(client: TestClient) -> None:
    response = client.get("/", follow_redirects=False)
    assert response.status_code in (302, 307)
    assert response.headers["location"] == "/ui/"


def test_number_is_server_set_and_shaped(client: TestClient) -> None:
    sample = make_sample(client, number="S-1999-00001")
    assert re.fullmatch(r"S-\d{4}-\d{5}", sample["number"])
    assert sample["number"] != "S-1999-00001"
    assert sample["status"] == "received"
    assert sample["archivedAt"] is None
    assert sample["handlingCount"] == 0
    assert sample["collectedAt"] == "2026-11-30T14:05:00Z"


def test_temperature_limits(client: TestClient) -> None:
    assert client.post("/samples", json=sample_body(temperature=8)).status_code == 400
    assert client.post("/samples", json=sample_body(temperature=-90.5)).status_code == 400
    assert client.post("/samples", json=sample_body(temperature=-90)).status_code == 201


def test_collected_at_needs_zone_and_not_future(client: TestClient) -> None:
    assert client.post("/samples", json=sample_body(collectedAt="2026-11-30T14:05:00")).status_code == 400
    assert client.post("/samples", json=sample_body(collectedAt="2999-01-01T00:00:00Z")).status_code == 400
    offset = client.post("/samples", json=sample_body(collectedAt="2026-11-30T15:05:00+01:00"))
    assert offset.status_code == 201
    assert offset.json()["collectedAt"] == "2026-11-30T14:05:00Z"


def test_errors_are_json(client: TestClient) -> None:
    missing = client.post("/samples", json={"kind": "blood"})
    assert missing.status_code == 400
    assert "error" in missing.json()
    unknown = client.get("/samples/nope")
    assert unknown.status_code == 404
    assert "error" in unknown.json()
    assert client.get("/no-such-route").status_code == 404


def test_lifecycle_and_archive(client: TestClient) -> None:
    sample = make_sample(client)
    sid = sample["id"]
    assert client.post(f"/samples/{sid}/report").status_code == 409
    assert client.post(f"/samples/{sid}/start").json()["status"] == "in-analysis"
    assert client.post(f"/samples/{sid}/dispose").status_code == 409
    assert client.post(f"/samples/{sid}/report").json()["status"] == "reported"
    assert client.post(f"/samples/{sid}/archive").json()["archivedAt"] is not None

    listing = client.get("/samples").json()
    assert all(item["id"] != sid for item in listing["items"])
    included = client.get("/samples", params={"archived": "include"}).json()
    assert any(item["id"] == sid for item in included["items"])

    assert client.post(f"/samples/{sid}/start").status_code == 409
    assert client.patch(f"/samples/{sid}", json={"location": "Shelf 9"}).status_code == 409
    assert client.post(f"/samples/{sid}/restore").json()["archivedAt"] is None


def test_log_entries_and_their_rules(client: TestClient) -> None:
    sample = make_sample(client)
    sid = sample["id"]
    entry = {
        "sampleId": sid,
        "handledBy": "Ana Lee",
        "handledAt": "2026-12-01T10:00:00+01:00",
        "step": "received",
    }
    created = client.post("/handlings", json=entry)
    assert created.status_code == 201, created.text
    assert created.json()["handledAt"] == "2026-12-01T09:00:00Z"

    before = client.post("/handlings", json={**entry, "handledAt": "2026-11-29T00:00:00Z"})
    assert before.status_code == 409

    assert client.post("/handlings", json={**entry, "sampleId": "nope"}).status_code == 400
    assert client.post("/handlings", json={**entry, "step": "lost"}).status_code == 400

    log = client.get(f"/samples/{sid}/handlings").json()
    assert log["total"] == 1
    assert client.get("/samples/nope/handlings").status_code == 404
    assert client.get("/handlings", params={"handledBy": "Ana Lee"}).json()["total"] == 1
    assert client.get(f"/samples/{sid}").json()["handlingCount"] == 1


def test_search_filter_and_paging(client: TestClient) -> None:
    make_sample(client, location="Freezer Alpha", collectedAt="2026-01-01T00:00:00Z")
    make_sample(client, kind="soil", location="Shelf B", collectedAt="2026-02-01T00:00:00Z")
    make_sample(client, collectedAt="2026-03-01T00:00:00Z", notes="Hemolysed")

    assert client.get("/samples", params={"q": "freezer"}).json()["total"] == 1
    assert client.get("/samples", params={"q": "hemolysed"}).json()["total"] == 1
    assert client.get("/samples", params={"kind": "soil"}).json()["total"] == 1

    ordered = client.get("/samples", params={"limit": 2}).json()
    assert ordered["total"] == 3
    assert len(ordered["items"]) == 2
    assert ordered["items"][0]["collectedAt"] == "2026-03-01T00:00:00Z"

    ranged = client.get(
        "/samples",
        params={"collectedAt.gte": "2026-01-15T00:00:00Z", "collectedAt.lt": "2026-02-15T00:00:00Z"},
    ).json()
    assert ranged["total"] == 1
