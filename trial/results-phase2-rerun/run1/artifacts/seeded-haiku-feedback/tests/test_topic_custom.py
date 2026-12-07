"""Hand-written tests for Topic's hooks: names kept in lower case, and a deleted topic leaves its feedback."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db


@pytest.fixture(scope='module')
def client() -> Iterator[TestClient]:
    """The app on its own in-memory database."""
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def test_hooks_loaded(client: TestClient) -> None:
    'Topic: the app starts with its hooks loaded'
    assert client.get('/topics').status_code == 200


def test_name_is_kept_in_lower_case(client: TestClient) -> None:
    r = client.post('/topics', json={'name': 'Cold Drinks'})
    assert r.status_code == 201
    assert r.json()['name'] == 'cold drinks'


def test_patch_keeps_name_in_lower_case(client: TestClient) -> None:
    tid = client.post('/topics', json={'name': 'soggy box'}).json()['id']
    r = client.patch('/topics/' + tid, json={'name': 'Soggy Crate'})
    assert r.status_code == 200
    assert r.json()['name'] == 'soggy crate'


def test_deleting_a_topic_takes_it_off_feedback(client: TestClient) -> None:
    tid = client.post('/topics', json={'name': 'wrong item'}).json()['id']
    f = client.post('/feedback', json={'score': 4, 'comment': 'Wrong item sent', 'channel': 'email'}).json()
    assert client.post('/feedback/' + f['id'] + '/add-topic', json={'topicId': tid}).status_code == 200
    assert client.delete('/topics/' + tid).status_code == 204
    r = client.get('/feedback/' + f['id'])
    assert r.status_code == 200
    assert tid not in r.json().get('topicIds', [])
