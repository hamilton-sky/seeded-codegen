"""Hand-written tests for Feedback's hooks: sentiment, the received time, topic links, triage, closed and new-only."""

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


def make_topic(client: TestClient, name: str) -> str:
    r = client.post('/topics', json={'name': name})
    assert r.status_code == 201, r.text
    return r.json()['id']


def make_feedback(client: TestClient, **fields: object) -> dict:
    body: dict = {'score': 9, 'comment': 'Lovely', 'channel': 'app'}
    body.update(fields)
    r = client.post('/feedback', json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_hooks_loaded(client: TestClient) -> None:
    'Feedback: the app starts with its hooks loaded'
    assert client.get('/feedback').status_code == 200


def test_sentiment_follows_score(client: TestClient) -> None:
    assert make_feedback(client, score=9)['sentiment'] == 'promoter'
    assert make_feedback(client, score=8)['sentiment'] == 'passive'
    assert make_feedback(client, score=6)['sentiment'] == 'detractor'


def test_received_at_defaults_to_now_in_utc(client: TestClient) -> None:
    assert make_feedback(client)['receivedAt'].endswith('Z')


def test_future_received_at_is_refused(client: TestClient) -> None:
    r = client.post('/feedback', json={'score': 5, 'comment': 'Late', 'channel': 'phone', 'receivedAt': '2999-01-01T00:00:00Z'})
    assert r.status_code == 400
    assert 'error' in r.json()


def test_patch_score_moves_sentiment(client: TestClient) -> None:
    f = make_feedback(client, score=9)
    r = client.patch('/feedback/' + f['id'], json={'score': 3})
    assert r.status_code == 200
    assert r.json()['sentiment'] == 'detractor'


def test_triage_needs_a_topic(client: TestClient) -> None:
    f = make_feedback(client)
    assert client.post('/feedback/' + f['id'] + '/triage').status_code == 409


def test_topic_average_and_count(client: TestClient) -> None:
    tid = make_topic(client, 'bruised fruit')
    a = make_feedback(client, score=9)
    b = make_feedback(client, score=5)
    for f in (a, b):
        assert client.post('/feedback/' + f['id'] + '/add-topic', json={'topicId': tid}).status_code == 200
    topic = client.get('/topics/' + tid).json()
    assert topic['feedbackCount'] == 2
    assert topic['averageScore'] == 7


def test_closed_feedback_is_frozen(client: TestClient) -> None:
    tid = make_topic(client, 'late driver')
    f = make_feedback(client)
    base = '/feedback/' + f['id']
    client.post(base + '/add-topic', json={'topicId': tid})
    assert client.post(base + '/triage').status_code == 200
    assert client.post(base + '/close').status_code == 200
    assert client.patch(base, json={'comment': 'changed'}).status_code == 409
    assert client.post(base + '/remove-topic', json={'topicId': tid}).status_code == 409


def test_only_new_feedback_can_be_deleted(client: TestClient) -> None:
    tid = make_topic(client, 'cold drinks')
    f = make_feedback(client)
    base = '/feedback/' + f['id']
    client.post(base + '/add-topic', json={'topicId': tid})
    assert client.post(base + '/triage').status_code == 200
    assert client.delete(base).status_code == 409


def test_deleting_new_feedback_updates_topic_count(client: TestClient) -> None:
    tid = make_topic(client, 'stale bread')
    f = make_feedback(client, score=10)
    client.post('/feedback/' + f['id'] + '/add-topic', json={'topicId': tid})
    assert client.delete('/feedback/' + f['id']).status_code == 204
    assert client.get('/topics/' + tid).json()['feedbackCount'] == 0


def test_sixth_topic_is_refused(client: TestClient) -> None:
    f = make_feedback(client)
    base = '/feedback/' + f['id']
    for i in range(5):
        tid = make_topic(client, 'six topic ' + str(i))
        assert client.post(base + '/add-topic', json={'topicId': tid}).status_code == 200
    extra = make_topic(client, 'six topic extra')
    assert client.post(base + '/add-topic', json={'topicId': extra}).status_code == 409
