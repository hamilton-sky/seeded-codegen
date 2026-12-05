from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app()) as test_client:
        yield test_client


def make_topic(client: TestClient, name: str) -> str:
    response = client.post("/topics", json={"name": name})
    assert response.status_code == 201, response.text
    topic_id: str = response.json()["id"]
    return topic_id


def make_feedback(client: TestClient, **fields: Any) -> dict[str, Any]:
    body: dict[str, Any] = {"score": 5, "comment": "Driver was late", "channel": "app"}
    body.update(fields)
    response = client.post("/feedback", json=body)
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()
    return data


def test_root_redirects(client: TestClient) -> None:
    response = client.get("/", follow_redirects=False)
    assert response.status_code in (302, 307)
    assert response.headers["location"] == "/ui/"


def test_topic_names_are_lower_case_and_unique(client: TestClient) -> None:
    response = client.post("/topics", json={"name": "Late Driver"})
    assert response.status_code == 201
    topic = response.json()
    assert topic["name"] == "late driver"
    assert topic["feedbackCount"] == 0
    assert topic["averageScore"] is None
    clash = client.post("/topics", json={"name": "LATE DRIVER"})
    assert clash.status_code == 409
    assert "error" in clash.json()
    assert client.post("/topics", json={"name": "x"}).status_code == 400
    assert client.get("/topics/nope").status_code == 404


def test_feedback_create_and_validation(client: TestClient) -> None:
    created = make_feedback(
        client,
        areas=["delivery", "delivery", "billing"],
        receivedAt="2026-11-28T19:20:00+01:00",
        status="closed",
    )
    assert created["areas"] == ["delivery", "billing"]
    assert created["receivedAt"] == "2026-11-28T18:20:00Z"
    assert created["sentiment"] == "detractor"
    assert created["status"] == "new"
    assert created["topicIds"] == []
    assert created["customerEmail"] is None

    bad_bodies: list[dict[str, Any]] = [
        {"score": 11, "comment": "x", "channel": "app"},
        {"score": 7.5, "comment": "x", "channel": "app"},
        {"score": 5, "comment": "", "channel": "app"},
        {"score": 5, "comment": "x", "channel": "fax"},
        {"score": 5, "comment": "x", "channel": "app", "areas": ["parking"]},
        {"score": 5, "comment": "x", "channel": "app", "topicIds": ["nope"]},
        {"score": 5, "comment": "x", "channel": "app", "receivedAt": "2026-11-28T18:20:00"},
        {"score": 5, "comment": "x", "channel": "app", "receivedAt": "2999-01-01T00:00:00Z"},
        {"score": 5, "comment": "x", "channel": "app", "customerEmail": "not-an-email"},
        {"comment": "x", "channel": "app"},
    ]
    for body in bad_bodies:
        response = client.post("/feedback", json=body)
        assert response.status_code == 400, body
        assert isinstance(response.json()["error"], str)


def test_lifecycle_and_topics(client: TestClient) -> None:
    topic_id = make_topic(client, "bruised fruit")
    item = make_feedback(client, score=9)
    fid = item["id"]
    assert client.post(f"/feedback/{fid}/triage").status_code == 409
    linked = client.put(f"/feedback/{fid}/topics/{topic_id}")
    assert linked.status_code == 200
    assert linked.json()["topicIds"] == [topic_id]
    assert client.put(f"/feedback/{fid}/topics/nope").status_code == 404
    triaged = client.post(f"/feedback/{fid}/triage")
    assert triaged.status_code == 200
    assert triaged.json()["status"] == "triaged"
    assert client.delete(f"/feedback/{fid}").status_code == 409
    closed = client.post(f"/feedback/{fid}/close")
    assert closed.json()["status"] == "closed"
    assert client.patch(f"/feedback/{fid}", json={"score": 1}).status_code == 409
    assert client.delete(f"/feedback/{fid}/topics/{topic_id}").status_code == 409
    reopened = client.post(f"/feedback/{fid}/reopen")
    assert reopened.json()["status"] == "triaged"

    topic = client.get(f"/topics/{topic_id}").json()
    assert topic["feedbackCount"] == 1
    assert topic["averageScore"] == 9
    listed = client.get(f"/topics/{topic_id}/feedback").json()
    assert [row["id"] for row in listed] == [fid]

    assert client.delete(f"/topics/{topic_id}").status_code == 204
    assert client.get(f"/feedback/{fid}").json()["topicIds"] == []


def test_sixth_topic_is_refused(client: TestClient) -> None:
    ids = [make_topic(client, f"topic {n}") for n in range(6)]
    item = make_feedback(client, topicIds=ids[:5])
    response = client.put(f"/feedback/{item['id']}/topics/{ids[5]}")
    assert response.status_code == 409


def test_list_filters_and_search(client: TestClient) -> None:
    make_feedback(client, score=2, comment="Bruised apples again", receivedAt="2026-11-01T10:00:00Z",
                  areas=["product"], customerEmail="ana@example.com")
    make_feedback(client, score=10, comment="Lovely driver", channel="phone",
                  receivedAt="2026-11-02T10:00:00Z", areas=["delivery", "support"])
    page = client.get("/feedback").json()
    assert page["total"] == 2
    assert page["items"][0]["comment"] == "Lovely driver"
    assert client.get("/feedback", params={"q": "APPLES bruised"}).json()["total"] == 1
    assert client.get("/feedback", params={"q": "ana@example"}).json()["total"] == 1
    assert client.get("/feedback", params={"sentiment": "promoter"}).json()["total"] == 1
    both = client.get("/feedback?areas=delivery&areas=support").json()
    assert both["total"] == 1
    assert client.get("/feedback?areas=delivery&areas=product").json()["total"] == 0
    assert client.get("/feedback", params={"score.gte": 3, "score.lte": 10}).json()["total"] == 1
    early = client.get("/feedback", params={"receivedAt.lt": "2026-11-02T00:00:00Z"}).json()
    assert early["total"] == 1
    assert client.get("/feedback", params={"limit": 1, "offset": 1}).json()["items"][0]["score"] == 2
    assert client.get("/feedback", params={"channel": "fax"}).status_code == 400
    assert client.get("/feedback", params={"receivedAt.gte": "2026-11-01"}).status_code == 400
