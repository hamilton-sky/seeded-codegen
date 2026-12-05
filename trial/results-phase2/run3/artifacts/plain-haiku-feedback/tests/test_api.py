from typing import Any

from fastapi.testclient import TestClient


def make_topic(client: TestClient, name: str) -> str:
    response = client.post("/topics", json={"name": name})
    assert response.status_code == 201
    topic_id: str = response.json()["id"]
    return topic_id


def make_feedback(client: TestClient, **overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {"score": 9, "comment": "Lovely fruit", "channel": "app"}
    body.update(overrides)
    response = client.post("/feedback", json=body)
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


def test_topic_names_are_lower_cased_and_unique(client: TestClient) -> None:
    response = client.post("/topics", json={"name": "Late Driver"})
    assert response.status_code == 201
    assert response.json()["name"] == "late driver"
    assert response.json()["averageScore"] is None
    assert client.post("/topics", json={"name": "LATE DRIVER"}).status_code == 409
    assert client.post("/topics", json={"name": "x"}).status_code == 400


def test_feedback_defaults_and_groups(client: TestClient) -> None:
    item = make_feedback(client, score=6, areas=["billing", "billing", "delivery"])
    assert item["status"] == "new"
    assert item["sentiment"] == "detractor"
    assert item["areas"] == ["billing", "delivery"]
    assert item["topicIds"] == []
    assert item["receivedAt"].endswith("Z")
    assert make_feedback(client, score=8)["sentiment"] == "passive"
    assert make_feedback(client, score=10)["sentiment"] == "promoter"


def test_bad_input_is_a_json_400(client: TestClient) -> None:
    for body in (
        {"score": 11, "comment": "x", "channel": "app"},
        {"score": 7.5, "comment": "x", "channel": "app"},
        {"score": 7, "comment": "", "channel": "app"},
        {"score": 7, "comment": "x", "channel": "fax"},
        {"score": 7, "comment": "x", "channel": "app", "areas": ["cake"]},
        {"score": 7, "comment": "x", "channel": "app", "receivedAt": "2026-11-28T18:20:00"},
        {"score": 7, "comment": "x", "channel": "app", "receivedAt": "2999-01-01T00:00:00Z"},
        {"score": 7, "comment": "x", "channel": "app", "topicIds": ["nope"]},
    ):
        response = client.post("/feedback", json=body)
        assert response.status_code == 400, body
        assert "error" in response.json()


def test_triage_needs_a_topic_and_moves_follow_the_rules(client: TestClient) -> None:
    item = make_feedback(client)
    fid = item["id"]
    assert client.post(f"/feedback/{fid}/triage").status_code == 409
    topic = make_topic(client, "late driver")
    assert client.put(f"/feedback/{fid}/topics/{topic}").status_code == 200
    assert client.post(f"/feedback/{fid}/triage").json()["status"] == "triaged"
    assert client.post(f"/feedback/{fid}/reopen").status_code == 409
    assert client.post(f"/feedback/{fid}/close").json()["status"] == "closed"
    assert client.patch(f"/feedback/{fid}", json={"score": 1}).status_code == 409
    assert client.delete(f"/feedback/{fid}").status_code == 409
    assert client.put(f"/feedback/{fid}/topics/{topic}").status_code == 409
    assert client.post(f"/feedback/{fid}/reopen").json()["status"] == "triaged"


def test_topic_links_and_statistics(client: TestClient) -> None:
    topic = make_topic(client, "bruised fruit")
    first = make_feedback(client, score=9, topicIds=[topic])
    make_feedback(client, score=6, topicIds=[topic])
    topics = client.get("/topics").json()
    assert topics == [
        {"id": topic, "name": "bruised fruit", "feedbackCount": 2, "averageScore": 7.5}
    ]
    assert [f["id"] for f in client.get(f"/topics/{topic}/feedback").json()] != []
    removed = client.delete(f"/feedback/{first['id']}/topics/{topic}")
    assert removed.json()["topicIds"] == []
    assert client.get("/topics").json()[0]["feedbackCount"] == 1
    assert client.put("/feedback/nope/topics/" + topic).status_code == 404
    assert client.put(f"/feedback/{first['id']}/topics/nope").status_code == 404


def test_sixth_topic_is_refused(client: TestClient) -> None:
    topics = [make_topic(client, f"topic {n}") for n in range(6)]
    item = make_feedback(client, topicIds=topics[:5])
    response = client.put(f"/feedback/{item['id']}/topics/{topics[5]}")
    assert response.status_code == 409
    # Repeats in the body count once, so five distinct topics are still allowed.
    repeated = make_feedback(client, topicIds=topics[:5] + topics[:1])
    assert repeated["topicIds"] == topics[:5]


def test_closed_feedback_keeps_its_topics(client: TestClient) -> None:
    topic = make_topic(client, "late driver")
    item = make_feedback(client, topicIds=[topic])
    client.post(f"/feedback/{item['id']}/triage")
    client.post(f"/feedback/{item['id']}/close")
    assert client.delete(f"/topics/{topic}").status_code == 409
    assert client.get(f"/feedback/{item['id']}").json()["topicIds"] == [topic]


def test_search_filters_and_paging(client: TestClient) -> None:
    make_feedback(client, score=2, comment="Bruised APPLES", customerEmail="ada@example.com",
                  receivedAt="2026-11-01T10:00:00Z", channel="phone")
    make_feedback(client, score=10, comment="Fast delivery", receivedAt="2026-11-02T10:00:00Z")
    make_feedback(client, score=9, comment="Late and bruised", receivedAt="2026-11-03T10:00:00Z",
                  areas=["delivery", "product"])

    assert client.get("/feedback", params={"q": "apples bruised"}).json()["total"] == 1
    assert client.get("/feedback", params={"q": "ada@EXAMPLE"}).json()["total"] == 1
    assert client.get("/feedback", params={"q": "bruised"}).json()["total"] == 2
    assert client.get("/feedback", params={"channel": "phone"}).json()["total"] == 1
    both = client.get("/feedback", params=[("areas", "delivery"), ("areas", "product")]).json()
    assert both["total"] == 1
    assert client.get("/feedback", params={"sentiment": "promoter"}).json()["total"] == 2
    assert client.get("/feedback", params={"score.gte": 9}).json()["total"] == 2
    window = client.get("/feedback", params={"receivedAt.gte": "2026-11-02T00:00:00Z",
                                             "receivedAt.lt": "2026-11-03T00:00:00Z"}).json()
    assert window["total"] == 1
    page = client.get("/feedback", params={"limit": 2, "offset": 0}).json()
    assert page["total"] == 3
    assert [i["receivedAt"] for i in page["items"]] == ["2026-11-03T10:00:00Z", "2026-11-02T10:00:00Z"]
    assert client.get("/feedback", params={"limit": 0}).status_code == 400


def test_delete_and_missing_ids(client: TestClient) -> None:
    item = make_feedback(client)
    assert client.get("/feedback/nope").status_code == 404
    assert client.patch("/feedback/nope", json={"score": 1}).status_code == 404
    assert client.post("/feedback/nope/triage").status_code == 404
    assert client.delete(f"/feedback/{item['id']}").status_code == 204
    assert client.get(f"/feedback/{item['id']}").status_code == 404
    assert client.get("/topics/nope/feedback").status_code == 404
    assert client.get("/nowhere").json() == {"error": "Not Found"}


def test_patch_replaces_topics_and_ignores_status(client: TestClient) -> None:
    first = make_topic(client, "late driver")
    second = make_topic(client, "bruised fruit")
    item = make_feedback(client, topicIds=[first])
    changed = client.patch(f"/feedback/{item['id']}", json={"topicIds": [second], "status": "closed"})
    assert changed.status_code == 200
    assert changed.json()["topicIds"] == [second]
    assert changed.json()["status"] == "new"
    assert client.patch(f"/feedback/{item['id']}", json={"score": None}).status_code == 400
