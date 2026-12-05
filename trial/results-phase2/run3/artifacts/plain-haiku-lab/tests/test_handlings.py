from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from tests.conftest import make_sample


def _entry(sample_id: str, **changes: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "sampleId": sample_id,
        "handledBy": "Ada Park",
        "handledAt": "2026-12-01T09:00:00Z",
        "step": "received",
    }
    body.update(changes)
    return body


def test_log_entry_is_counted_and_listed_in_order(client: TestClient) -> None:
    sample = make_sample(client)
    sid = sample["id"]
    late = client.post("/handlings", json=_entry(sid, step="analysed", handledAt="2026-12-02T09:00:00Z"))
    early = client.post("/handlings", json=_entry(sid, note="arrived"))
    assert late.status_code == 201 and early.status_code == 201
    log = client.get(f"/samples/{sid}/handlings").json()
    assert [entry["step"] for entry in log] == ["received", "analysed"]
    assert client.get(f"/samples/{sid}").json()["handlingCount"] == 2


def test_entry_before_collection_is_refused(client: TestClient) -> None:
    sid = make_sample(client)["id"]
    response = client.post("/handlings", json=_entry(sid, handledAt="2026-11-01T00:00:00Z"))
    assert response.status_code == 409


def test_entry_rules_are_400_for_bad_input(client: TestClient) -> None:
    sid = make_sample(client)["id"]
    assert client.post("/handlings", json=_entry("nope")).status_code == 400
    assert client.post("/handlings", json=_entry(sid, handledAt="2026-12-01T09:00:00")).status_code == 400
    assert client.post("/handlings", json=_entry(sid, handledBy="A")).status_code == 400
    assert client.post("/handlings", json=_entry(sid, step="split")).status_code == 400


def test_entries_are_found_by_who(client: TestClient) -> None:
    sid = make_sample(client)["id"]
    client.post("/handlings", json=_entry(sid))
    client.post("/handlings", json=_entry(sid, handledBy="Ben Okafor"))
    found: dict[str, Any] = client.get("/handlings?handledBy=Ben%20Okafor").json()
    assert found["total"] == 1
    assert found["items"][0]["handledBy"] == "Ben Okafor"


def test_disposed_sample_takes_no_entries(client: TestClient) -> None:
    sid = make_sample(client)["id"]
    client.post(f"/samples/{sid}/dispose")
    assert client.post("/handlings", json=_entry(sid)).status_code == 409


def test_entries_cannot_be_changed_or_removed(client: TestClient) -> None:
    sid = make_sample(client)["id"]
    entry_id = client.post("/handlings", json=_entry(sid)).json()["id"]
    assert client.delete(f"/handlings/{entry_id}").status_code == 405
    assert client.patch(f"/handlings/{entry_id}", json={"note": "x"}).status_code == 405
    assert client.get(f"/handlings/{entry_id}").status_code == 200
