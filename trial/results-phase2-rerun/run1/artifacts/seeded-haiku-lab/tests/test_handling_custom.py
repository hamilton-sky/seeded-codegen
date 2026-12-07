"""Hand-written tests for Handling's hooks (beforeCreate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
"""

import datetime
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    """The app on its own in-memory database."""
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def _stamp(days: int) -> str:
    moment = datetime.datetime.now(datetime.UTC) + datetime.timedelta(days=days)
    return moment.strftime("%Y-%m-%dT%H:%M:%S") + "Z"


def _sample(client: TestClient, collected: str = "2026-11-30T14:05:00Z") -> str:
    r = client.post(
        "/samples",
        json={"kind": "blood", "collectedAt": collected, "location": "Freezer 3", "temperature": 4},
    )
    assert r.status_code == 201
    return r.json()["id"]


def _log(client: TestClient, sample_id: str, handled_at: str) -> object:
    return client.post(
        "/handlings",
        json={"sampleId": sample_id, "handledBy": "Ann", "handledAt": handled_at, "step": "received"},
    )


def test_hooks_loaded(client: TestClient) -> None:
    "Handling: the app starts with its hooks loaded"
    assert client.get("/handlings").status_code == 200


def test_log_entry_after_collection_is_accepted(client: TestClient) -> None:
    sample = _sample(client)
    assert _log(client, sample, "2026-11-30T15:05:00+01:00").status_code == 201


def test_log_entry_before_collection_is_refused(client: TestClient) -> None:
    sample = _sample(client)
    assert _log(client, sample, "2026-11-30T13:00:00Z").status_code == 409


def test_log_entry_in_future_is_refused(client: TestClient) -> None:
    sample = _sample(client)
    assert _log(client, sample, _stamp(2)).status_code == 400


def test_log_entry_on_archived_sample_is_refused(client: TestClient) -> None:
    sample = _sample(client)
    assert client.post(f"/samples/{sample}/dispose").status_code == 200
    assert client.post(f"/samples/{sample}/archive").status_code == 200
    assert _log(client, sample, "2026-11-30T15:05:00Z").status_code == 409
