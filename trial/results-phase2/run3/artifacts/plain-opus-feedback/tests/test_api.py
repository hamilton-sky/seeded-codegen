from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine


@pytest.fixture()
def client() -> Iterator[TestClient]:
    with TestClient(create_app(make_engine(""))) as c:
        yield c


def _topic(client: TestClient, name: str) -> dict[str, Any]:
    r = client.post("/topics", json={"name": name})
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def _feedback(client: TestClient, **extra: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {"score": 3, "comment": "Driver was late", "channel": "app"}
    payload.update(extra)
    r = client.post("/feedback", json=payload)
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def test_root_redirects(client: TestClient) -> None:
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert r.headers["location"] == "/ui/"


def test_topics_lowercase_unique_and_stats(client: TestClient) -> None:
    t = _topic(client, "Late Driver")
    assert t["name"] == "late driver"
    assert t["feedbackCount"] == 0 and t["averageScore"] is None
    assert client.post("/topics", json={"name": "LATE driver"}).status_code == 409
    assert client.post("/topics", json={"name": "x"}).status_code == 400
    _feedback(client, score=3, topicIds=[t["id"]])
    _feedback(client, score=8, topicIds=[t["id"]])
    got = client.get(f"/topics/{t['id']}").json()
    assert got["feedbackCount"] == 2 and got["averageScore"] == 5.5
    assert len(client.get(f"/topics/{t['id']}/feedback").json()) == 2
    assert client.get("/topics/nope").json() == {"error": "topic nope not found"}


def test_feedback_create_and_validation(client: TestClient) -> None:
    f = _feedback(client, areas=["delivery", "billing", "delivery"], receivedAt="2026-11-28T19:20:00+01:00")
    assert f["areas"] == ["billing", "delivery"]
    assert f["receivedAt"] == "2026-11-28T18:20:00Z"
    assert f["sentiment"] == "detractor" and f["status"] == "new" and f["topicIds"] == []
    bad: list[dict[str, Any]] = [
        {"score": 11, "comment": "x", "channel": "app"},
        {"score": 5.5, "comment": "x", "channel": "app"},
        {"score": 5, "comment": "", "channel": "app"},
        {"score": 5, "comment": "x", "channel": "fax"},
        {"score": 5, "comment": "x", "channel": "app", "areas": ["food"]},
        {"score": 5, "comment": "x", "channel": "app", "topicIds": ["nope"]},
        {"score": 5, "comment": "x", "channel": "app", "receivedAt": "2026-11-28T18:20:00"},
        {"score": 5, "comment": "x", "channel": "app", "receivedAt": "2999-01-01T00:00:00Z"},
    ]
    for payload in bad:
        r = client.post("/feedback", json=payload)
        assert r.status_code == 400, payload
        assert "error" in r.json()


def test_lifecycle(client: TestClient) -> None:
    t = _topic(client, "bruised fruit")
    f = _feedback(client)
    fid = f["id"]
    assert client.post(f"/feedback/{fid}/triage").status_code == 409
    r = client.put(f"/feedback/{fid}/topics/{t['id']}")
    assert r.status_code == 200 and r.json()["topicIds"] == [t["id"]]
    assert client.post(f"/feedback/{fid}/triage").json()["status"] == "triaged"
    assert client.delete(f"/feedback/{fid}").status_code == 409
    assert client.post(f"/feedback/{fid}/close").json()["status"] == "closed"
    assert client.patch(f"/feedback/{fid}", json={"score": 9}).status_code == 409
    assert client.delete(f"/feedback/{fid}/topics/{t['id']}").status_code == 409
    assert client.post(f"/feedback/{fid}/reopen").json()["status"] == "triaged"
    assert client.patch(f"/feedback/{fid}", json={"score": 9, "status": "new"}).json()["sentiment"] == "promoter"
    assert client.delete(f"/topics/{t['id']}").status_code == 204
    assert client.get(f"/feedback/{fid}").json()["topicIds"] == []


def test_search_filters_and_pages(client: TestClient) -> None:
    _feedback(client, comment="Bruised apples again", customerEmail="ann@example.com",
              receivedAt="2026-11-01T10:00:00Z", areas=["product"])
    _feedback(client, comment="Lovely driver", score=10, receivedAt="2026-11-02T10:00:00Z")
    r = client.get("/feedback", params={"q": "APPLES bruised"}).json()
    assert r["total"] == 1
    assert client.get("/feedback", params={"q": "ann@"}).json()["total"] == 1
    assert client.get("/feedback", params={"sentiment": "promoter"}).json()["total"] == 1
    assert client.get("/feedback", params={"areas": ["product", "billing"]}).json()["total"] == 0
    assert client.get("/feedback", params={"score.gte": "4"}).json()["total"] == 1
    assert client.get("/feedback", params={"receivedAt.lt": "2026-11-02T00:00:00Z"}).json()["total"] == 1
    page = client.get("/feedback", params={"limit": "1"}).json()
    assert page["total"] == 2 and page["items"][0]["comment"] == "Lovely driver"
    assert client.get("/feedback", params={"channel": "fax"}).status_code == 400
