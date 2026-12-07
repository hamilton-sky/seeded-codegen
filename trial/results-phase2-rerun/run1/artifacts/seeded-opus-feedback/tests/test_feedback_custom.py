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


def _feedback(client: TestClient, score: int = 5, **extra: object) -> dict:
    r = client.post("/feedback", json={"score": score, "comment": "late again", "channel": "app", **extra})
    assert r.status_code == 201, r.text
    return r.json()


def test_hooks_loaded(client: TestClient) -> None:
    "Feedback: the app starts with its hooks loaded"
    assert client.get("/feedback").status_code == 200


def test_sentiment_follows_score(client: TestClient) -> None:
    "Feedback: sentiment is worked out from the score"
    assert _feedback(client, 6)["sentiment"] == "detractor"
    assert _feedback(client, 7)["sentiment"] == "passive"
    row = _feedback(client, 10)
    assert row["sentiment"] == "promoter"
    r = client.patch(f"/feedback/{row['id']}", json={"score": 0})
    assert r.status_code == 200
    assert r.json()["sentiment"] == "detractor"


def test_received_at_defaults_and_not_future(client: TestClient) -> None:
    "Feedback: receivedAt is now when not given and is never in the future"
    row = _feedback(client)
    assert row["receivedAt"].endswith("Z")
    r = client.post(
        "/feedback", json={"score": 5, "comment": "x", "channel": "app", "receivedAt": "2999-01-01T00:00:00Z"}
    )
    assert r.status_code == 400
    assert "error" in r.json()


def test_triage_needs_topic_and_closed_is_locked(client: TestClient) -> None:
    "Feedback: triage needs a topic; closed feedback can't change or be deleted"
    row = _feedback(client)
    assert client.post(f"/feedback/{row['id']}/triage").status_code == 409
    topic = client.post("/topics", json={"name": "Late Driver"}).json()
    r = client.post(f"/feedback/{row['id']}/add-topic", json={"topicId": topic["id"]})
    assert r.status_code == 200
    assert client.post(f"/feedback/{row['id']}/triage").status_code == 200
    assert client.delete(f"/feedback/{row['id']}").status_code == 409
    assert client.post(f"/feedback/{row['id']}/close").status_code == 200
    assert client.patch(f"/feedback/{row['id']}", json={"score": 9}).status_code == 409
    assert client.post(f"/feedback/{row['id']}/remove-topic", json={"topicId": topic["id"]}).status_code == 409
    assert client.post(f"/feedback/{row['id']}/reopen").json()["status"] == "triaged"


def test_topic_figures(client: TestClient) -> None:
    "Feedback: a topic counts its feedback and averages their scores"
    topic = client.post("/topics", json={"name": "bruised fruit"}).json()
    assert topic["feedbackCount"] == 0
    assert topic["averageScore"] is None
    a = _feedback(client, 3)
    b = _feedback(client, 8)
    client.post(f"/feedback/{a['id']}/add-topic", json={"topicId": topic["id"]})
    client.post(f"/feedback/{b['id']}/add-topic", json={"topicId": topic["id"]})
    got = client.get(f"/topics/{topic['id']}").json()
    assert got["feedbackCount"] == 2
    assert got["averageScore"] == 5.5
    assert client.delete(f"/feedback/{a['id']}").status_code == 204
    got = client.get(f"/topics/{topic['id']}").json()
    assert got["feedbackCount"] == 1
    assert got["averageScore"] == 8


def test_unknown_topic_is_404(client: TestClient) -> None:
    "Feedback: adding an unknown topic is a 404"
    row = _feedback(client)
    assert client.post(f"/feedback/{row['id']}/add-topic", json={"topicId": "nope"}).status_code == 404
