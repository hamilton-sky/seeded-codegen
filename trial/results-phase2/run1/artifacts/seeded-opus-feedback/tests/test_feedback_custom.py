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


def _feedback(client: TestClient, score: int = 3, **extra: object) -> dict:
    body = {"score": score, "comment": "Driver was late", "channel": "app", "receivedAt": "2026-11-28T18:20:00Z"}
    body.update(extra)
    r = client.post("/feedback", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_hooks_loaded(client: TestClient) -> None:
    "Feedback: the app starts with its hooks loaded"
    assert client.get("/feedback").status_code == 200


def test_sentiment_from_score(client: TestClient) -> None:
    "Feedback: sentiment follows the score"
    assert _feedback(client, 6)["sentiment"] == "detractor"
    assert _feedback(client, 7)["sentiment"] == "passive"
    f = _feedback(client, 10)
    assert f["sentiment"] == "promoter"
    r = client.patch(f"/feedback/{f['id']}", json={"score": 0})
    assert r.status_code == 200
    assert r.json()["sentiment"] == "detractor"


def test_received_at_default_and_future(client: TestClient) -> None:
    "Feedback: receivedAt defaults to now and may not be in the future"
    r = client.post("/feedback", json={"score": 5, "comment": "ok", "channel": "email"})
    assert r.status_code == 201
    assert r.json()["receivedAt"].endswith("Z")
    r = client.post(
        "/feedback", json={"score": 5, "comment": "ok", "channel": "email", "receivedAt": "2999-01-01T00:00:00Z"}
    )
    assert r.status_code == 400


def test_workflow(client: TestClient) -> None:
    "Feedback: triage needs a topic, closed is frozen, only new can be deleted"
    f = _feedback(client, 4)
    assert client.post(f"/feedback/{f['id']}/triage").status_code == 409
    topic = client.post("/topics", json={"name": "Late Driver"}).json()
    r = client.patch(f"/feedback/{f['id']}", json={"topicIds": [topic["id"]]})
    assert r.status_code == 200
    t = client.get(f"/topics/{topic['id']}").json()
    assert t["feedbackCount"] == 1
    assert t["averageScore"] == 4
    r = client.post(f"/feedback/{f['id']}/triage")
    assert r.status_code == 200
    assert r.json()["status"] == "triaged"
    assert client.delete(f"/feedback/{f['id']}").status_code == 409
    assert client.post(f"/feedback/{f['id']}/close").status_code == 200
    assert client.patch(f"/feedback/{f['id']}", json={"score": 9}).status_code == 409
    r = client.post(f"/feedback/{f['id']}/reopen")
    assert r.status_code == 200
    assert r.json()["status"] == "triaged"


def test_delete_new(client: TestClient) -> None:
    "Feedback: new feedback can be deleted"
    f = _feedback(client)
    assert client.delete(f"/feedback/{f['id']}").status_code == 204
