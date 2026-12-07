'''Hand-written tests for Handling's hooks (beforeCreate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest).
'''

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db

SAMPLE = {'kind': 'soil', 'collectedAt': '2026-11-30T14:05:00Z', 'location': 'Shelf 1', 'temperature': 4}


@pytest.fixture(scope='module')
def client() -> Iterator[TestClient]:
    '''The app on its own in-memory database.'''
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def new_sample(client: TestClient, location: str) -> str:
    r = client.post('/samples', json={**SAMPLE, 'location': location})
    assert r.status_code == 201, r.text
    return r.json()['id']


def entry(sample_id: str, handled_at: str) -> dict:
    return {'sampleId': sample_id, 'handledBy': 'Ann', 'handledAt': handled_at, 'step': 'received'}


def test_hooks_loaded(client: TestClient) -> None:
    'Handling: the app starts with its hooks loaded'
    assert client.get('/handlings').status_code == 200


def test_entry_in_future_refused(client: TestClient) -> None:
    sample_id = new_sample(client, 'Shelf 2')
    r = client.post('/handlings', json=entry(sample_id, '2999-01-01T00:00:00Z'))
    assert r.status_code == 400


def test_entry_before_collection_refused(client: TestClient) -> None:
    sample_id = new_sample(client, 'Shelf 3')
    r = client.post('/handlings', json=entry(sample_id, '2026-11-30T13:00:00Z'))
    assert r.status_code == 409


def test_entry_on_archived_sample_refused(client: TestClient) -> None:
    sample_id = new_sample(client, 'Shelf 4')
    assert client.post(f'/samples/{sample_id}/start').status_code == 200
    assert client.post(f'/samples/{sample_id}/report').status_code == 200
    assert client.post(f'/samples/{sample_id}/archive').status_code == 200
    r = client.post('/handlings', json=entry(sample_id, '2026-12-01T09:00:00Z'))
    assert r.status_code == 409
