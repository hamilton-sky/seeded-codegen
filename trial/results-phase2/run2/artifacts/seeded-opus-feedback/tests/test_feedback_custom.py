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


def _feedback(client: TestClient, **extra: object) -> dict:
    body = {"comment": "Driver was late", "score": 3, "channel": "app"}
    body.update(extra)
    r = client.post("/feedback", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _topic(client: TestClient, name: str) -> dict:
    r = client.post("/topics", json={"name": name})
    assert r.status_code == 201, r.text
    return r.json()


def test_hooks_loaded(client: TestClient) -> None:
    "Feedback: the app starts with its hooks loaded"
    assert client.get("/feedback").status_code == 200


def test_sentiment_from_score(client: TestClient) -> None:
    "Feedback: the group follows the score"
    assert _feedback(client, score=6)["sentiment"] == "detractor"
    assert _feedback(client, score=7)["sentiment"] == "passive"
    row = _feedback(client, score=10)
    assert row["sentiment"] == "promoter"
    r = client.patch(f"/feedback/{row['id']}", json={"score": 8})
    assert r.status_code == 200
    assert r.json()["sentiment"] == "passive"


def test_received_at_defaults_and_not_future(client: TestClient) -> None:
    "Feedback: receivedAt defaults to now and may not be in the future"
    row = _feedback(client)
    assert isinstance(row["receivedAt"], str) and row["receivedAt"].endswith("Z")
    r = client.post("/feedback", json={"comment": "x", "score": 5, "channel": "email", "receivedAt": "2999-01-01T00:00:00Z"})
    assert r.status_code == 400


def test_triage_needs_topic_and_closed_is_kept(client: TestClient) -> None:
    "Feedback: triage needs a topic; closed feedback is kept; only new feedback is deleted"
    row = _feedback(client)
    assert client.post(f"/feedback/{row['id']}/triage").status_code == 409
    topic = _topic(client, "Late Driver")
    assert topic["name"] == "late driver"
    assert client.patch(f"/feedback/{row['id']}", json={"topicIds": [topic["id"]]}).status_code == 200
    assert client.post(f"/feedback/{row['id']}/triage").status_code == 200
    assert client.delete(f"/feedback/{row['id']}").status_code == 409
    assert client.post(f"/feedback/{row['id']}/close").status_code == 200
    assert client.patch(f"/feedback/{row['id']}", json={"score": 9}).status_code == 409
    assert client.post(f"/feedback/{row['id']}/reopen").json()["status"] == "triaged"


def test_sixth_topic_refused(client: TestClient) -> None:
    "Feedback: at most five topics"
    ids = [_topic(client, f"limit topic {i}")["id"] for i in range(6)]
    r = client.post("/feedback", json={"comment": "x", "score": 5, "channel": "phone", "topicIds": ids})
    assert r.status_code in (400, 409)


def test_topic_stats(client: TestClient) -> None:
    "Feedback: a topic counts its feedback and averages their scores"
    topic = _topic(client, "bruised fruit")
    assert topic["feedbackCount"] == 0 and topic["averageScore"] is None
    a = _feedback(client, score=4, topicIds=[topic["id"]])
    _feedback(client, score=9, topicIds=[topic["id"]])
    t = client.get(f"/topics/{topic['id']}").json()
    assert t["feedbackCount"] == 2 and t["averageScore"] == 6.5
    assert client.delete(f"/feedback/{a['id']}").status_code == 204
    t = client.get(f"/topics/{topic['id']}").json()
    assert t["feedbackCount"] == 1 and t["averageScore"] == 9
