"""Hand-written tests for Feedback's hooks (beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete)."""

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


def _make(client: TestClient, **extra: object) -> dict:
    body = {"comment": "Driver was late", "score": 3, "channel": "app", **extra}
    r = client.post("/feedback", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_hooks_loaded(client: TestClient) -> None:
    "Feedback: the app starts with its hooks loaded"
    assert client.get("/feedback").status_code == 200


def test_sentiment_follows_score(client: TestClient) -> None:
    "Feedback: sentiment is detractor, passive or promoter by score"
    assert _make(client, score=6)["sentiment"] == "detractor"
    assert _make(client, score=7)["sentiment"] == "passive"
    row = _make(client, score=10)
    assert row["sentiment"] == "promoter"
    r = client.patch(f"/feedback/{row['id']}", json={"score": 0})
    assert r.status_code == 200
    assert r.json()["sentiment"] == "detractor"


def test_received_at_defaults_to_now(client: TestClient) -> None:
    "Feedback: receivedAt is now when left out, in UTC"
    row = _make(client)
    assert isinstance(row["receivedAt"], str) and row["receivedAt"].endswith("Z")


def test_received_at_not_in_future(client: TestClient) -> None:
    "Feedback: a receivedAt in the future is a 400"
    r = client.post(
        "/feedback", json={"comment": "x", "score": 5, "channel": "app", "receivedAt": "2999-01-01T00:00:00Z"}
    )
    assert r.status_code == 400
    assert "error" in r.json()


def test_triage_needs_topic(client: TestClient) -> None:
    "Feedback: triage with no topic is a 409"
    row = _make(client)
    assert client.post(f"/feedback/{row['id']}/triage").status_code == 409


def test_flow_and_delete_only_new(client: TestClient) -> None:
    "Feedback: triage with a topic, closed is frozen, only new is deleted"
    topic = client.post("/topics", json={"name": "late driver"}).json()
    row = _make(client, topicIds=[topic["id"]])
    assert client.post(f"/feedback/{row['id']}/triage").status_code == 200
    assert client.delete(f"/feedback/{row['id']}").status_code == 409
    assert client.post(f"/feedback/{row['id']}/close").status_code == 200
    assert client.patch(f"/feedback/{row['id']}", json={"score": 9}).status_code == 409
    assert client.post(f"/feedback/{row['id']}/reopen").json()["status"] == "triaged"
    fresh = _make(client)
    assert client.delete(f"/feedback/{fresh['id']}").status_code == 204
