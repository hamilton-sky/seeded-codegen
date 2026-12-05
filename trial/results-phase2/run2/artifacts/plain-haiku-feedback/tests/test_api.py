from typing import Any

from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, make_sessionmaker, migrate


def make_client() -> TestClient:
    engine = make_engine(":memory:")
    migrate(engine)
    return TestClient(create_app(make_sessionmaker(engine)))


def make_feedback(client: TestClient, **over: Any) -> dict[str, Any]:
    body: dict[str, Any] = {"score": 3, "comment": "Driver was late", "channel": "app"}
    body.update(over)
    res = client.post("/feedback", json=body)
    assert res.status_code == 201, res.text
    data: dict[str, Any] = res.json()
    return data


def test_topic_names_are_lower_case_and_unique() -> None:
    client = make_client()
    res = client.post("/topics", json={"name": "Late Driver"})
    assert res.status_code == 201
    assert res.json()["name"] == "late driver"
    assert client.post("/topics", json={"name": "LATE DRIVER"}).status_code == 409
    assert client.post("/topics", json={"name": "x"}).status_code == 400


def test_feedback_lifecycle_and_rules() -> None:
    client = make_client()
    topic = client.post("/topics", json={"name": "late driver"}).json()
    fb = make_feedback(client, topicIds=[topic["id"]], status="closed")
    assert fb["status"] == "new"
    assert fb["sentiment"] == "detractor"
    assert fb["receivedAt"].endswith("Z")

    assert client.post(f"/feedback/{fb['id']}/reopen").status_code == 409
    assert client.post(f"/feedback/{fb['id']}/triage").status_code == 200
    assert client.post(f"/feedback/{fb['id']}/close").status_code == 200
    assert client.patch(f"/feedback/{fb['id']}", json={"score": 9}).status_code == 409
    assert client.delete(f"/feedback/{fb['id']}").status_code == 409
    assert client.post(f"/feedback/{fb['id']}/reopen").json()["status"] == "triaged"


def test_triage_needs_a_topic() -> None:
    client = make_client()
    fb = make_feedback(client)
    res = client.post(f"/feedback/{fb['id']}/triage")
    assert res.status_code == 409
    assert "error" in res.json()


def test_bad_input_is_400_with_error_json() -> None:
    client = make_client()
    assert client.post("/feedback", json={"score": 11, "comment": "x", "channel": "app"}).status_code == 400
    naive = {"score": 5, "comment": "x", "channel": "app", "receivedAt": "2026-11-28T18:20:00"}
    res = client.post("/feedback", json=naive)
    assert res.status_code == 400
    assert "error" in res.json()
    future = {"score": 5, "comment": "x", "channel": "app", "receivedAt": "2999-01-01T00:00:00Z"}
    assert client.post("/feedback", json=future).status_code == 400


def test_topic_links_and_search() -> None:
    client = make_client()
    topic = client.post("/topics", json={"name": "bruised fruit"}).json()
    fb = make_feedback(client, comment="Bananas were BRUISED", customerEmail="ada@example.com")
    other = make_feedback(client, comment="Lovely drivers", score=10)

    res = client.put(f"/feedback/{fb['id']}/topics/{topic['id']}")
    assert res.status_code == 200
    assert res.json()["topicIds"] == [topic["id"]]
    assert client.put(f"/feedback/{fb['id']}/topics/nope").status_code == 404

    found = client.get("/feedback", params={"q": "fruit bruised"}).json()
    assert found["total"] == 0
    found = client.get("/feedback", params={"q": "BANANAS bruised"}).json()
    assert [i["id"] for i in found["items"]] == [fb["id"]]
    by_topic = client.get("/feedback", params={"topicIds": topic["id"]}).json()
    assert by_topic["total"] == 1

    stats = client.get(f"/topics/{topic['id']}").json()
    assert stats["feedbackCount"] == 1
    assert stats["averageScore"] == 3.0
    assert client.get("/feedback", params={"sentiment": "promoter"}).json()["total"] == 1
    assert other["id"] != fb["id"]


def test_unknown_routes_and_ids_are_json_404() -> None:
    client = make_client()
    res = client.get("/feedback/nope")
    assert res.status_code == 404
    assert "error" in res.json()
    assert client.get("/api/nothing").status_code == 404
