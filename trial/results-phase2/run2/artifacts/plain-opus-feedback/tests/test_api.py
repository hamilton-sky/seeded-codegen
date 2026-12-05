from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app


@pytest.fixture()
def client() -> Iterator[TestClient]:
    with TestClient(create_app()) as c:
        yield c


def make_topic(client: TestClient, name: str) -> dict[str, Any]:
    r = client.post("/topics", json={"name": name})
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    return data


def make_feedback(client: TestClient, **fields: Any) -> dict[str, Any]:
    body: dict[str, Any] = {"score": 5, "comment": "The driver was late", "channel": "app"}
    body.update(fields)
    r = client.post("/feedback", json=body)
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    return data


def test_root_redirects(client: TestClient) -> None:
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert r.headers["location"] == "/ui/"


def test_topic_names(client: TestClient) -> None:
    t = make_topic(client, "Late Driver")
    assert t["name"] == "late driver"
    assert t["feedbackCount"] == 0 and t["averageScore"] is None
    assert client.post("/topics", json={"name": "LATE driver"}).status_code == 409
    assert client.post("/topics", json={"name": "x"}).status_code == 400
    assert client.post("/topics", json={}).json()["error"]
    assert client.get("/topics/nope").status_code == 404
    assert isinstance(client.get("/topics").json(), list)


def test_feedback_create_and_validation(client: TestClient) -> None:
    fb = make_feedback(client, areas=["billing", "billing"], receivedAt="2026-11-28T19:20:00+01:00")
    assert fb["areas"] == ["billing"]
    assert fb["topicIds"] == []
    assert fb["receivedAt"] == "2026-11-28T18:20:00Z"
    assert fb["sentiment"] == "detractor" and fb["status"] == "new"
    assert fb["customerEmail"] is None
    bad: list[dict[str, Any]] = [
        {"score": 11, "comment": "x", "channel": "app"},
        {"score": 5, "comment": "", "channel": "app"},
        {"score": 5, "comment": "x", "channel": "fax"},
        {"score": 5, "comment": "x", "channel": "app", "areas": ["food"]},
        {"score": 5, "comment": "x", "channel": "app", "receivedAt": "2026-11-28T18:20:00"},
        {"score": 5, "comment": "x", "channel": "app", "receivedAt": "2999-11-28T18:20:00Z"},
        {"score": 5, "comment": "x", "channel": "app", "topicIds": ["nope"]},
        {"score": 5, "comment": "x" * 5001, "channel": "app"},
    ]
    for body in bad:
        r = client.post("/feedback", json=body)
        assert r.status_code == 400, body
        assert "error" in r.json()


def test_workflow_and_topics(client: TestClient) -> None:
    t = make_topic(client, "bruised fruit")
    fb = make_feedback(client, score=9, status="closed")
    assert fb["status"] == "new" and fb["sentiment"] == "promoter"
    fid = fb["id"]
    assert client.post(f"/feedback/{fid}/triage").status_code == 409
    r = client.put(f"/feedback/{fid}/topics/{t['id']}")
    assert r.status_code == 200 and r.json()["topicIds"] == [t["id"]]
    assert client.post(f"/feedback/{fid}/triage").json()["status"] == "triaged"
    assert client.delete(f"/feedback/{fid}").status_code == 409
    assert client.post(f"/feedback/{fid}/close").json()["status"] == "closed"
    assert client.patch(f"/feedback/{fid}", json={"score": 3}).status_code == 409
    assert client.delete(f"/feedback/{fid}/topics/{t['id']}").status_code == 409
    assert client.post(f"/feedback/{fid}/reopen").json()["status"] == "triaged"
    topic = client.get(f"/topics/{t['id']}").json()
    assert topic["feedbackCount"] == 1 and topic["averageScore"] == 9
    assert len(client.get(f"/topics/{t['id']}/feedback").json()) == 1
    assert client.delete(f"/topics/{t['id']}").status_code == 204
    assert client.get(f"/feedback/{fid}").json()["topicIds"] == []


def test_sixth_topic(client: TestClient) -> None:
    ids = [make_topic(client, f"topic {i}")["id"] for i in range(6)]
    fb = make_feedback(client, topicIds=ids[:5])
    assert client.put(f"/feedback/{fb['id']}/topics/{ids[5]}").status_code == 409
    assert client.patch(f"/feedback/{fb['id']}", json={"topicIds": ids}).status_code == 400


def test_list_filters(client: TestClient) -> None:
    make_feedback(client, score=2, comment="Bruised apples", areas=["product", "delivery"],
                  receivedAt="2026-11-01T10:00:00Z")
    make_feedback(client, score=10, comment="Lovely", customerEmail="Ann@Example.com",
                  receivedAt="2026-11-02T10:00:00Z")
    page = client.get("/feedback").json()
    assert page["total"] == 2 and page["items"][0]["comment"] == "Lovely"
    assert client.get("/feedback?q=APPLES bruised").json()["total"] == 1
    assert client.get("/feedback?q=ann@example").json()["total"] == 1
    assert client.get("/feedback?areas=product&areas=delivery").json()["total"] == 1
    assert client.get("/feedback?areas=product&areas=billing").json()["total"] == 0
    assert client.get("/feedback?sentiment=promoter").json()["total"] == 1
    assert client.get("/feedback?score.gte=3&score.lte=10").json()["total"] == 1
    assert client.get("/feedback?receivedAt.lt=2026-11-02T00:00:00Z").json()["total"] == 1
    assert len(client.get("/feedback?limit=1&offset=1").json()["items"]) == 1
    assert client.get("/feedback?status=bogus").status_code == 400
