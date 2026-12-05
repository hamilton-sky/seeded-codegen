"""Hand-written tests for Feedback's hooks (beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (hookSets: receivedAt, sentiment): pin here what your hooks do.
"""

from collections.abc import Iterator
from typing import Any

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


def _feedback(client: TestClient, **overrides: object) -> dict[str, Any]:
    body: dict[str, object] = {"score": 8, "comment": "Fine", "channel": "app"}
    body.update(overrides)
    r = client.post("/feedback", json=body)
    assert r.status_code == 201, r.text
    created: dict[str, Any] = r.json()
    return created


def _topic(client: TestClient, name: str) -> dict[str, Any]:
    r = client.post("/topics", json={"name": name})
    assert r.status_code == 201, r.text
    created: dict[str, Any] = r.json()
    return created


def test_hooks_loaded(client: TestClient) -> None:
    "Feedback: the app starts with its hooks loaded"
    assert client.get("/feedback").status_code == 200


def test_group_follows_score(client: TestClient) -> None:
    "Feedback: 6 is a detractor, 7 passive, 9 a promoter"
    assert _feedback(client, score=6)["sentiment"] == "detractor"
    assert _feedback(client, score=7)["sentiment"] == "passive"
    assert _feedback(client, score=9)["sentiment"] == "promoter"


def test_received_at_defaults_to_now_and_is_utc(client: TestClient) -> None:
    "Feedback: no received time is set to now, in UTC"
    assert _feedback(client)["receivedAt"].endswith("Z")


def test_future_received_at_is_refused(client: TestClient) -> None:
    "Feedback: a received time in the future is a 400"
    r = client.post("/feedback", json={"score": 5, "comment": "x", "channel": "app", "receivedAt": "2999-01-01T00:00:00Z"})
    assert r.status_code == 400
    assert "error" in r.json()


def test_triage_needs_a_topic(client: TestClient) -> None:
    "Feedback: triage with no topic is a 409 and writes nothing"
    f = _feedback(client, comment="no topic yet")
    assert client.post(f"/feedback/{f['id']}/triage").status_code == 409
    assert client.get(f"/feedback/{f['id']}").json()["status"] == "new"


def test_topic_figures_follow_feedback(client: TestClient) -> None:
    "Feedback: a topic counts its feedback and averages their scores to two decimals"
    t = _topic(client, "stats topic")
    f1 = _feedback(client, score=6)
    f2 = _feedback(client, score=10)
    assert client.post(f"/feedback/{f1['id']}/add-topic", json={"topicId": t["id"]}).status_code == 200
    assert client.post(f"/feedback/{f2['id']}/add-topic", json={"topicId": t["id"]}).status_code == 200
    topic = client.get(f"/topics/{t['id']}").json()
    assert topic["feedbackCount"] == 2
    assert topic["averageScore"] == 8


def test_closed_feedback_is_locked(client: TestClient) -> None:
    "Feedback: closed feedback refuses changes and deletion; reopening returns it to triaged"
    t = _topic(client, "locked topic")
    f = _feedback(client, comment="to close")
    assert client.post(f"/feedback/{f['id']}/add-topic", json={"topicId": t["id"]}).status_code == 200
    assert client.post(f"/feedback/{f['id']}/triage").status_code == 200
    assert client.post(f"/feedback/{f['id']}/close").status_code == 200
    assert client.patch(f"/feedback/{f['id']}", json={"comment": "changed"}).status_code == 409
    assert client.delete(f"/feedback/{f['id']}").status_code == 409
    assert client.post(f"/feedback/{f['id']}/reopen").json()["status"] == "triaged"
