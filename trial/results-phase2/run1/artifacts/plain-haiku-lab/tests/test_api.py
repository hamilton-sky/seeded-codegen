import re
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app

SAMPLE: dict[str, Any] = {
    "kind": "blood",
    "collectedAt": "2020-01-02T03:04:05Z",
    "location": "Freezer A",
    "temperature": -80,
}


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app(None)) as test_client:
        yield test_client


def make_sample(client: TestClient, **changes: Any) -> dict[str, Any]:
    response = client.post("/samples", json={**SAMPLE, **changes})
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


def log(client: TestClient, sample_id: str, **changes: Any) -> Any:
    entry: dict[str, Any] = {
        "sampleId": sample_id,
        "handledBy": "Ada Park",
        "handledAt": "2020-01-02T04:00:00Z",
        "step": "received",
    }
    entry.update(changes)
    return client.post("/handlings", json=entry)


def test_number_status_and_defaults(client: TestClient) -> None:
    sample = make_sample(client)
    assert re.fullmatch(r"S-\d{4}-00001", sample["number"])
    assert sample["status"] == "received"
    assert sample["archivedAt"] is None
    assert sample["handlingCount"] == 0
    assert sample["collectedAt"] == "2020-01-02T03:04:05Z"


def test_numbers_count_up_and_client_values_are_ignored(client: TestClient) -> None:
    make_sample(client)
    second = make_sample(client, number="S-1999-99999", status="reported")
    assert second["number"].endswith("-00002")
    assert second["status"] == "received"


def test_temperature_limits(client: TestClient) -> None:
    assert client.post("/samples", json={**SAMPLE, "temperature": 8}).status_code == 400
    assert client.post("/samples", json={**SAMPLE, "temperature": 7.9}).status_code == 201
    assert client.post("/samples", json={**SAMPLE, "temperature": -90}).status_code == 201
    assert client.post("/samples", json={**SAMPLE, "temperature": -90.5}).status_code == 400
    assert client.post("/samples", json={**SAMPLE, "temperature": "5"}).status_code == 400


def test_collection_time_needs_a_zone_and_not_the_future(client: TestClient) -> None:
    naive = client.post("/samples", json={**SAMPLE, "collectedAt": "2020-01-02T03:04:05"})
    assert naive.status_code == 400
    future = client.post("/samples", json={**SAMPLE, "collectedAt": "2999-01-01T00:00:00Z"})
    assert future.status_code == 400
    offset = make_sample(client, collectedAt="2020-01-02T04:04:05+01:00")
    assert offset["collectedAt"] == "2020-01-02T03:04:05Z"


def test_bad_kind_and_missing_fields_are_400(client: TestClient) -> None:
    assert client.post("/samples", json={**SAMPLE, "kind": "milk"}).status_code == 400
    missing = {k: v for k, v in SAMPLE.items() if k != "location"}
    response = client.post("/samples", json=missing)
    assert response.status_code == 400
    assert "error" in response.json()


def test_unknown_id_and_route_are_json_404(client: TestClient) -> None:
    response = client.get("/samples/nope")
    assert response.status_code == 404
    assert response.json()["error"]
    assert client.get("/no-such-route").status_code == 404


def test_lifecycle_moves(client: TestClient) -> None:
    sample = make_sample(client)
    sid = sample["id"]
    assert client.post(f"/samples/{sid}/report").status_code == 409
    assert client.post(f"/samples/{sid}/start").json()["status"] == "in-analysis"
    assert client.post(f"/samples/{sid}/dispose").status_code == 409
    assert client.post(f"/samples/{sid}/archive").status_code == 409
    assert client.post(f"/samples/{sid}/report").json()["status"] == "reported"
    archived = client.post(f"/samples/{sid}/archive").json()
    assert archived["archivedAt"] is not None
    assert client.post(f"/samples/{sid}/archive").status_code == 409
    restored = client.post(f"/samples/{sid}/restore").json()
    assert restored["archivedAt"] is None
    assert client.post(f"/samples/{sid}/restore").status_code == 409


def test_in_analysis_cannot_be_disposed_and_disposed_takes_nothing(client: TestClient) -> None:
    sid = make_sample(client)["id"]
    client.post(f"/samples/{sid}/start")
    assert client.post(f"/samples/{sid}/dispose").status_code == 409
    client.post(f"/samples/{sid}/report")
    assert client.post(f"/samples/{sid}/dispose").json()["status"] == "disposed"
    assert client.post(f"/samples/{sid}/start").status_code == 409
    assert log(client, sid).status_code == 409


def test_archived_samples_are_hidden_and_frozen(client: TestClient) -> None:
    sid = make_sample(client, location="Shelf Z")["id"]
    client.post(f"/samples/{sid}/start")
    client.post(f"/samples/{sid}/report")
    client.post(f"/samples/{sid}/archive")
    listed = client.get("/samples").json()
    assert listed["total"] == 0
    included = client.get("/samples", params={"archived": "include"}).json()
    assert included["total"] == 1
    assert log(client, sid).status_code == 409
    patched = client.patch(f"/samples/{sid}", json={"location": "Shelf Y"})
    assert patched.status_code == 409
    assert client.get(f"/samples/{sid}").json()["location"] == "Shelf Z"


def test_log_entries_checked_and_ordered(client: TestClient) -> None:
    sid = make_sample(client)["id"]
    assert log(client, sid, handledAt="2999-01-01T00:00:00Z").status_code == 400
    assert log(client, sid, handledAt="2019-01-01T00:00:00Z").status_code == 409
    assert log(client, "nope").status_code == 400
    assert log(client, sid, handledAt="2020-01-02T05:00:00Z", step="moved").status_code == 201
    assert log(client, sid, handledAt="2020-01-02T04:00:00Z", step="received").status_code == 201
    entries = client.get(f"/samples/{sid}/handlings").json()["items"]
    assert [e["step"] for e in entries] == ["received", "moved"]
    assert client.get(f"/samples/{sid}").json()["handlingCount"] == 2


def test_log_is_never_changed_or_removed(client: TestClient) -> None:
    sid = make_sample(client)["id"]
    entry = log(client, sid).json()
    assert client.patch(f"/handlings/{entry['id']}", json={"note": "x"}).status_code == 405
    assert client.delete(f"/handlings/{entry['id']}").status_code == 405
    assert client.get(f"/handlings/{entry['id']}").json()["handledBy"] == "Ada Park"


def test_search_filters_and_paging(client: TestClient) -> None:
    make_sample(client, location="Freezer North", notes="haemolysed")
    make_sample(client, kind="soil", location="Shelf South", collectedAt="2021-01-01T00:00:00Z")
    make_sample(client, kind="soil", collectedAt="2022-01-01T00:00:00Z")

    assert client.get("/samples", params={"q": "NORTH"}).json()["total"] == 1
    assert client.get("/samples", params={"q": "haemo"}).json()["total"] == 1
    assert client.get("/samples", params={"kind": "soil"}).json()["total"] == 2
    ranged = client.get(
        "/samples",
        params={"collectedAt.gte": "2020-06-01T00:00:00Z", "collectedAt.lt": "2022-01-01T00:00:00Z"},
    ).json()
    assert ranged["total"] == 1
    page = client.get("/samples", params={"limit": 2, "offset": 0}).json()
    assert page["total"] == 3
    times = [item["collectedAt"] for item in page["items"]]
    assert times == sorted(times, reverse=True)
    assert client.get("/samples", params={"status": "bogus"}).status_code == 400


def test_handlings_found_by_who(client: TestClient) -> None:
    sid = make_sample(client)["id"]
    log(client, sid, handledBy="Ada Park")
    log(client, sid, handledBy="Ben Ko")
    found = client.get("/handlings", params={"handledBy": "Ben Ko"}).json()
    assert found["total"] == 1
    assert found["items"][0]["handledBy"] == "Ben Ko"


def test_root_redirects_to_ui(client: TestClient) -> None:
    response = client.get("/", follow_redirects=False)
    assert response.status_code in (302, 307)
    assert response.headers["location"] == "/ui/"
