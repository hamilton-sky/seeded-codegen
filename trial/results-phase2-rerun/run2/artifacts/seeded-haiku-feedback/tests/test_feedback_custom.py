from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db

NEW_FEEDBACK = {"score": 3, "comment": "Late", "channel": "email"}


@pytest.fixture()
def client() -> Iterator[TestClient]:
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def make_topic(client: TestClient, name: str) -> str:
    return client.post("/topics", json={"name": name}).json()["id"]


def test_sentiment_from_score(client: TestClient) -> None:
    body = client.post("/feedback", json={**NEW_FEEDBACK, "score": 9}).json()
    assert body["sentiment"] == "promoter"
    assert body["status"] == "new"


def test_future_time_refused(client: TestClient) -> None:
    r = client.post("/feedback", json={**NEW_FEEDBACK, "receivedAt": "2999-01-01T00:00:00Z"})
    assert r.status_code == 400


def test_triage_needs_a_topic(client: TestClient) -> None:
    fid = client.post("/feedback", json=NEW_FEEDBACK).json()["id"]
    assert client.post(f"/feedback/{fid}/triage").status_code == 409


def test_closed_feedback_is_frozen(client: TestClient) -> None:
    fid = client.post("/feedback", json=NEW_FEEDBACK).json()["id"]
    tid = make_topic(client, "late driver")
    assert client.post(f"/feedback/{fid}/add-topic", json={"topicId": tid}).status_code == 200
    assert client.post(f"/feedback/{fid}/triage").status_code == 200
    assert client.post(f"/feedback/{fid}/close").status_code == 200
    assert client.patch(f"/feedback/{fid}", json={"comment": "changed"}).status_code == 409
    assert client.post(f"/feedback/{fid}/reopen").status_code == 200


def test_only_new_feedback_deletes(client: TestClient) -> None:
    fid = client.post("/feedback", json=NEW_FEEDBACK).json()["id"]
    assert client.post(f"/feedback/{fid}/triage").status_code == 409
    tid = make_topic(client, "late driver")
    client.post(f"/feedback/{fid}/add-topic", json={"topicId": tid})
    client.post(f"/feedback/{fid}/triage")
    assert client.delete(f"/feedback/{fid}").status_code == 409


def test_topic_average_follows_scores(client: TestClient) -> None:
    tid = make_topic(client, "late driver")
    f1 = client.post("/feedback", json={**NEW_FEEDBACK, "score": 3}).json()["id"]
    f2 = client.post("/feedback", json={**NEW_FEEDBACK, "score": 10}).json()["id"]
    client.post(f"/feedback/{f1}/add-topic", json={"topicId": tid})
    client.post(f"/feedback/{f2}/add-topic", json={"topicId": tid})
    topic = client.get(f"/topics/{tid}").json()
    assert topic["feedbackCount"] == 2
    assert topic["averageScore"] == 6.5
