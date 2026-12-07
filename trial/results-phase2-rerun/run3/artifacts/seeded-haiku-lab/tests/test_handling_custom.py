'''Hand-written tests for Handling's hooks (beforeCreate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest).
'''

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db


@pytest.fixture(scope='module')
def client() -> Iterator[TestClient]:
    '''The app on its own in-memory database.'''
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def _sample(client: TestClient, collected: str = '2020-01-01T10:00:00Z') -> str:
    r = client.post('/samples', json={'kind': 'blood', 'collectedAt': collected, 'location': 'Freezer 1', 'temperature': 4})
    assert r.status_code == 201
    return r.json()['id']


def _entry(sample_id: str, handled: str) -> dict:
    return {'sampleId': sample_id, 'handledBy': 'Ann', 'handledAt': handled, 'step': 'received'}


def test_hooks_loaded(client: TestClient) -> None:
    'Handling: the app starts with its hooks loaded'
    assert client.get('/handlings').status_code == 200


def test_entry_ok(client: TestClient) -> None:
    sid = _sample(client)
    assert client.post('/handlings', json=_entry(sid, '2020-01-02T10:00:00Z')).status_code == 201


def test_entry_before_collection_refused(client: TestClient) -> None:
    sid = _sample(client)
    r = client.post('/handlings', json=_entry(sid, '2019-12-31T10:00:00Z'))
    assert r.status_code == 409
    assert 'error' in r.json()


def test_entry_in_future_refused(client: TestClient) -> None:
    sid = _sample(client)
    assert client.post('/handlings', json=_entry(sid, '2999-01-01T00:00:00Z')).status_code == 400


def test_entry_unknown_sample_refused(client: TestClient) -> None:
    assert client.post('/handlings', json=_entry('nope', '2020-01-02T10:00:00Z')).status_code == 400


def test_entry_on_disposed_refused(client: TestClient) -> None:
    sid = _sample(client)
    assert client.post(f'/samples/{sid}/dispose').status_code == 200
    assert client.post('/handlings', json=_entry(sid, '2020-01-02T10:00:00Z')).status_code == 409
