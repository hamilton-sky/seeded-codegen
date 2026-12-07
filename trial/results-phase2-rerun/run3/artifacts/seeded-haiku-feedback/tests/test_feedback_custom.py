"""Hand-written tests for Feedback's hooks (beforeCreate, beforeUpdate, afterCreate, afterUpdate, beforeDelete).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (hookSets: receivedAt, sentiment, areas): pin here what your hooks do.
"""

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


def _new(client: TestClient, **extra: object) -> dict:
    body = {"score": 9, "comment": "Great service", "channel": "app", **extra}
    r = client.post("/feedback", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_hooks_loaded(client: TestClient) -> None:
    "Feedback: the app starts with its hooks loaded"
    assert client.get("/feedback").status_code == 200


def test_received_at_defaults_to_now_in_utc(client: TestClient) -> None:
    "Feedback: receivedAt defaults to now, in UTC"
    assert _new(client)["receivedAt"].endswith("Z")


def test_future_received_at_is_refused(client: TestClient) -> None:
    "Feedback: a receivedAt in the future is a 400 and writes nothing"
    r = client.post("/feedback", json={"score": 5, "comment": "x", "channel": "app", "receivedAt": "2999-01-01T00:00:00Z"})
    assert r.status_code == 400
    assert "error" in r.json()


def test_sentiment_follows_score(client: TestClient) -> None:
    "Feedback: sentiment is 0-6 detractor, 7-8 passive, 9-10 promoter"
    assert _new(client, score=6)["sentiment"] == "detractor"
    assert _new(client, score=8)["sentiment"] == "passive"
    assert _new(client, score=10)["sentiment"] == "promoter"


def test_triage_needs_a_topic(client: TestClient) -> None:
    "Feedback: triage with no topic is a 409"
    fid = _new(client)["id"]
    assert client.post(f"/feedback/{fid}/triage").status_code == 409


def test_closed_feedback_is_kept(client: TestClient) -> None:
    "Feedback: closed feedback refuses changes and deletes"
    topic = client.post("/topics", json={"name": "Late Driver"})
    assert topic.status_code == 201
    assert topic.json()["name"] == "late driver"
    fid = _new(client)["id"]
    assert client.post(f"/feedback/{fid}/add-topic", json={"topicId": topic.json()["id"]}).status_code == 200
    assert client.post(f"/feedback/{fid}/triage").status_code == 200
    assert client.post(f"/feedback/{fid}/close").status_code == 200
    assert client.patch(f"/feedback/{fid}", json={"score": 1}).status_code == 409
    assert client.delete(f"/feedback/{fid}").status_code == 409
