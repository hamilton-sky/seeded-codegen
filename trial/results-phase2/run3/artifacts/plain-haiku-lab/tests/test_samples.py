from __future__ import annotations

import re
from typing import Any

from fastapi.testclient import TestClient

from tests.conftest import make_sample, sample_body


def test_create_numbers_and_defaults(client: TestClient) -> None:
    sample = make_sample(client, number="S-1999-00001")
    assert re.fullmatch(r"S-\d{4}-\d{5}", sample["number"])
    assert sample["number"] != "S-1999-00001"
    assert sample["status"] == "received"
    assert sample["archivedAt"] is None
    assert sample["handlingCount"] == 0
    assert sample["collectedAt"] == "2026-11-30T14:05:00Z"


def test_numbers_count_up(client: TestClient) -> None:
    first = make_sample(client)
    second = make_sample(client)
    assert int(second["number"][-5:]) == int(first["number"][-5:]) + 1


def test_temperature_limits(client: TestClient) -> None:
    assert client.post("/samples", json=sample_body(temperature=8)).status_code == 400
    assert client.post("/samples", json=sample_body(temperature=-90.5)).status_code == 400
    assert client.post("/samples", json=sample_body(temperature=-90)).status_code == 201


def test_collected_time_needs_zone_and_not_future(client: TestClient) -> None:
    naive = client.post("/samples", json=sample_body(collectedAt="2026-11-30T14:05:00"))
    future = client.post("/samples", json=sample_body(collectedAt="2999-01-01T00:00:00Z"))
    assert naive.status_code == 400
    assert future.status_code == 400
    assert "error" in naive.json()


def test_offset_time_is_answered_in_utc(client: TestClient) -> None:
    sample = make_sample(client, collectedAt="2026-11-30T15:05:00+01:00")
    assert sample["collectedAt"] == "2026-11-30T14:05:00Z"


def test_moves_follow_the_status_rules(client: TestClient) -> None:
    sample = make_sample(client)
    sid = sample["id"]
    assert client.post(f"/samples/{sid}/report").status_code == 409
    started = client.post(f"/samples/{sid}/start")
    assert started.status_code == 200
    assert started.json()["status"] == "in-analysis"
    assert client.post(f"/samples/{sid}/dispose").status_code == 409
    reported = client.post(f"/samples/{sid}/report")
    assert reported.json()["status"] == "reported"


def test_archived_sample_refuses_changes_and_log_entries(client: TestClient) -> None:
    sample = make_sample(client)
    sid = sample["id"]
    client.post(f"/samples/{sid}/dispose")
    archived = client.post(f"/samples/{sid}/archive")
    assert archived.status_code == 200
    assert archived.json()["archivedAt"] is not None
    assert client.post(f"/samples/{sid}/archive").status_code == 409
    assert client.patch(f"/samples/{sid}", json={"location": "Shelf 9"}).status_code == 409
    entry = {"handledBy": "Ada Park", "handledAt": "2026-12-01T09:00:00Z", "step": "moved"}
    assert client.post("/handlings", json={**entry, "sampleId": sid}).status_code == 409
    restored = client.post(f"/samples/{sid}/restore")
    assert restored.status_code == 200
    assert restored.json()["archivedAt"] is None


def test_archived_samples_are_hidden_unless_asked(client: TestClient) -> None:
    kept = make_sample(client, location="Keep shelf")
    gone = make_sample(client, location="Gone shelf")
    client.post(f"/samples/{gone['id']}/dispose")
    client.post(f"/samples/{gone['id']}/archive")
    listed: dict[str, Any] = client.get("/samples").json()
    assert [item["id"] for item in listed["items"]] == [kept["id"]]
    everything: dict[str, Any] = client.get("/samples?archived=include").json()
    assert everything["total"] == 2


def test_list_search_filter_and_paging(client: TestClient) -> None:
    make_sample(client, collectedAt="2026-11-01T00:00:00Z", location="Freezer A")
    make_sample(client, collectedAt="2026-11-02T00:00:00Z", kind="soil", notes="Riverbank")
    make_sample(client, collectedAt="2026-11-03T00:00:00Z", location="freezer B")
    page: dict[str, Any] = client.get("/samples?limit=2").json()
    assert page["total"] == 3
    assert [item["collectedAt"] for item in page["items"]] == [
        "2026-11-03T00:00:00Z",
        "2026-11-02T00:00:00Z",
    ]
    found: dict[str, Any] = client.get("/samples?q=FREEZER").json()
    assert found["total"] == 2
    soil: dict[str, Any] = client.get("/samples?kind=soil").json()
    assert soil["total"] == 1
    ranged: dict[str, Any] = client.get(
        "/samples?collectedAt.gte=2026-11-02T00:00:00Z&collectedAt.lt=2026-11-03T00:00:00Z"
    ).json()
    assert ranged["total"] == 1


def test_unknown_ids_and_routes_answer_json_404(client: TestClient) -> None:
    for response in (
        client.get("/samples/nope"),
        client.get("/samples/nope/handlings"),
        client.get("/handlings/nope"),
        client.get("/no-such-thing"),
    ):
        assert response.status_code == 404
        assert "error" in response.json()


def test_root_redirects_to_ui(client: TestClient) -> None:
    response = client.get("/", follow_redirects=False)
    assert response.status_code in (302, 307)
    assert response.headers["location"] == "/ui/"
