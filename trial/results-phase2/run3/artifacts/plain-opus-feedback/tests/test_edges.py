from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine


@pytest.fixture()
def client() -> Iterator[TestClient]:
    with TestClient(create_app(make_engine(""))) as c:
        yield c


def test_edges(client: TestClient) -> None:
    ids = [client.post("/topics", json={"name": f"topic {i}"}).json()["id"] for i in range(6)]
    f = client.post("/feedback", json={"score": 9, "comment": "ok", "channel": "store", "topicIds": ids[:5]}).json()
    assert f["sentiment"] == "promoter" and len(f["topicIds"]) == 5
    assert client.put(f"/feedback/{f['id']}/topics/{ids[5]}").status_code == 409
    assert client.put(f"/feedback/{f['id']}/topics/nope").status_code == 404
    assert client.put(f"/feedback/nope/topics/{ids[0]}").status_code == 404
    assert client.post("/feedback", json={"score": 1, "comment": "x", "channel": "app", "topicIds": ids}).status_code == 400
    assert client.patch(f"/feedback/{f['id']}", json={"score": None}).status_code == 400
    assert client.patch(f"/feedback/{f['id']}", json={"customerEmail": "nope"}).status_code == 400
    r = client.patch(f"/feedback/{f['id']}", json={"customerEmail": "a@b.co", "topicIds": [ids[0], ids[0]]})
    assert r.status_code == 200 and r.json()["topicIds"] == [ids[0]] and r.json()["customerEmail"] == "a@b.co"
    r = client.post("/feedback", content=b"not json", headers={"content-type": "application/json"})
    assert r.status_code == 400 and "error" in r.json()
    assert client.post("/feedback").status_code == 400
    assert client.patch(f"/topics/{ids[1]}", json={"name": "TOPIC 2"}).status_code == 409
    assert client.patch(f"/topics/{ids[1]}", json={"name": "Topic 1"}).status_code == 200
    assert client.post("/feedback/nope/triage").status_code == 404
    assert client.post(f"/feedback/{f['id']}/close").status_code == 409
    assert client.post(f"/feedback/{f['id']}/reopen").status_code == 409
    assert client.get("/feedback", params={"topicIds": ids[0]}).json()["total"] == 1
    assert client.get("/feedback", params={"score.gte": "x"}).status_code == 400
    assert client.delete(f"/feedback/{f['id']}").status_code == 204
    assert client.get(f"/feedback/{f['id']}").status_code == 404
