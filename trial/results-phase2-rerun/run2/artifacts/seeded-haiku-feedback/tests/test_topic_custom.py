from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db


@pytest.fixture()
def client() -> Iterator[TestClient]:
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def test_name_kept_in_lower_case(client: TestClient) -> None:
    r = client.post("/topics", json={"name": "Late Driver"})
    assert r.status_code == 201
    assert r.json()["name"] == "late driver"


def test_name_taken_in_any_case(client: TestClient) -> None:
    client.post("/topics", json={"name": "late driver"})
    assert client.post("/topics", json={"name": "LATE DRIVER"}).status_code == 409


def test_new_topic_has_no_feedback(client: TestClient) -> None:
    topic = client.post("/topics", json={"name": "bruised fruit"}).json()
    assert topic["feedbackCount"] == 0
    assert topic["averageScore"] is None
