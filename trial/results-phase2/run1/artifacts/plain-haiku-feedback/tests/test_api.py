from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


@pytest.fixture
def client() -> Iterator[TestClient]:
    engine = make_engine("sqlite://")
    migrate(engine)
    yield TestClient(create_app(engine))


def _topic(client: TestClient, name: str) -> dict[str, Any]:
    r = client.post("/topics", json={"name": name})
    assert r.status_code == 201
    body: dict[str, Any] = r.json()
    return body


def _feedback(client: TestClient, **extra: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {"score": 9, "comment": "Lovely fruit", "channel": "app"}
    payload.update(extra)
    r = client.post("/feedback", json=payload)
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def test_root_redirects_to_ui(client: TestClient) -> None:
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert r.headers["location"] == "/ui/"


def test_topic_name_rules(client: TestClient) -> None:
    assert client.post("/topics", json={"name": "x"}).status_code == 400
    assert client.post("/topics", json={"name": "a" * 41}).status_code == 400
    topic = _topic(client, "Late Driver")
    assert topic["name"] == "late driver"
    assert topic["feedbackCount"] == 0
    assert topic["averageScore"] is None
    assert client.post("/topics", json={"name": "LATE DRIVER"}).status_code == 409


def test_feedback_defaults_and_sentiment(client: TestClient) -> None:
    fb = _feedback(client, score=7, status="closed")
    assert fb["areas"] == []
    assert fb["topicIds"] == []
    assert fb["status"] == "new"
    assert fb["sentiment"] == "passive"
    assert fb["receivedAt"].endswith("Z")


def test_bad_feedback_is_400(client: TestClient) -> None:
    assert client.post("/feedback", json={"score": 11, "comment": "x", "channel": "app"}).status_code == 400
    assert client.post("/feedback", json={"score": 7.5, "comment": "x", "channel": "app"}).status_code == 400
    assert client.post("/feedback", json={"score": 7, "comment": "x", "channel": "fax"}).status_code == 400
    assert client.post("/feedback", json={"score": 7, "comment": "x", "channel": "app", "areas": ["cars"]}).status_code == 400
    assert client.post(
        "/feedback", json={"score": 7, "comment": "x", "channel": "app", "receivedAt": "2026-01-01T10:00:00"}
    ).status_code == 400
    assert client.post(
        "/feedback", json={"score": 7, "comment": "x", "channel": "app", "receivedAt": "2999-01-01T10:00:00Z"}
    ).status_code == 400


def test_areas_dedupe(client: TestClient) -> None:
    fb = _feedback(client, areas=["billing", "billing", "delivery"])
    assert fb["areas"] == ["billing", "delivery"]


def test_triage_needs_topic_and_moves(client: TestClient) -> None:
    topic = _topic(client, "late driver")
    fb = _feedback(client)
    assert client.post(f"/feedback/{fb['id']}/triage").status_code == 409
    r = client.put(f"/feedback/{fb['id']}/topics/{topic['id']}")
    assert r.status_code == 200
    assert r.json()["topicIds"] == [topic["id"]]
    r = client.post(f"/feedback/{fb['id']}/triage")
    assert r.status_code == 200
    assert r.json()["status"] == "triaged"
    r = client.post(f"/feedback/{fb['id']}/close")
    assert r.json()["status"] == "closed"
    assert client.patch(f"/feedback/{fb['id']}", json={"score": 1}).status_code == 409
    assert client.put(f"/feedback/{fb['id']}/topics/{topic['id']}").status_code == 409
    assert client.delete(f"/feedback/{fb['id']}").status_code == 409
    r = client.post(f"/feedback/{fb['id']}/reopen")
    assert r.json()["status"] == "triaged"


def test_unknown_ids_are_404_json(client: TestClient) -> None:
    r = client.get("/feedback/nope")
    assert r.status_code == 404
    assert "error" in r.json()
    assert client.get("/topics/nope/feedback").status_code == 404
    assert client.put("/feedback/nope/topics/nope").status_code == 404


def test_sixth_topic_is_409(client: TestClient) -> None:
    fb = _feedback(client)
    for i in range(6):
        topic = _topic(client, f"topic {i}")
        r = client.put(f"/feedback/{fb['id']}/topics/{topic['id']}")
        assert r.status_code == (200 if i < 5 else 409)


def test_deleting_topic_removes_it_from_feedback(client: TestClient) -> None:
    topic = _topic(client, "bruised fruit")
    fb = _feedback(client, topicIds=[topic["id"]])
    assert client.delete(f"/topics/{topic['id']}").status_code == 204
    assert client.get(f"/feedback/{fb['id']}").json()["topicIds"] == []


def test_search_and_filters(client: TestClient) -> None:
    _feedback(client, comment="Bruised apples", customerEmail="ada@example.com", score=3,
              receivedAt="2026-01-02T10:00:00Z", areas=["product", "delivery"])
    _feedback(client, comment="Great service", score=10, receivedAt="2026-01-03T10:00:00Z", areas=["product"])
    r = client.get("/feedback", params={"q": "APPLES bruised"})
    assert r.json()["total"] == 1
    r = client.get("/feedback", params={"q": "ada"})
    assert r.json()["total"] == 1
    r = client.get("/feedback", params=[("areas", "product"), ("areas", "delivery")])
    assert r.json()["total"] == 1
    r = client.get("/feedback", params={"sentiment": "promoter"})
    assert r.json()["total"] == 1
    r = client.get("/feedback", params={"score.lte": "5"})
    assert r.json()["total"] == 1
    r = client.get("/feedback", params={"receivedAt.gte": "2026-01-02T12:00:00Z"})
    items = r.json()["items"]
    assert r.json()["total"] == 1
    assert items[0]["comment"] == "Great service"


def test_pagination_newest_first(client: TestClient) -> None:
    for day in range(1, 4):
        _feedback(client, receivedAt=f"2026-01-0{day}T10:00:00Z")
    r = client.get("/feedback", params={"limit": 2, "offset": 0})
    body = r.json()
    assert body["total"] == 3
    assert [i["receivedAt"] for i in body["items"]] == ["2026-01-03T10:00:00Z", "2026-01-02T10:00:00Z"]


def test_topic_average_score(client: TestClient) -> None:
    topic = _topic(client, "bruised fruit")
    _feedback(client, score=4, topicIds=[topic["id"]])
    _feedback(client, score=7, topicIds=[topic["id"]])
    _feedback(client, score=10)
    r = client.get(f"/topics/{topic['id']}")
    assert r.json()["feedbackCount"] == 2
    assert r.json()["averageScore"] == 5.5
    assert len(client.get(f"/topics/{topic['id']}/feedback").json()) == 2
