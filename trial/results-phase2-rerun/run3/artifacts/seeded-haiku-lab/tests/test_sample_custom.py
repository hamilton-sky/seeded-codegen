'''Hand-written tests for Sample's hooks and actions.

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


def _create(client: TestClient, collected: str = '2020-01-01T10:00:00Z') -> str:
    r = client.post('/samples', json={'kind': 'blood', 'collectedAt': collected, 'location': 'Freezer 1', 'temperature': 4})
    assert r.status_code == 201
    return r.json()['id']


def test_hooks_loaded(client: TestClient) -> None:
    'Sample: the app starts with its hooks loaded'
    assert client.get('/samples').status_code == 200


def test_collected_in_future_refused(client: TestClient) -> None:
    r = client.post('/samples', json={'kind': 'blood', 'collectedAt': '2999-01-01T00:00:00Z', 'location': 'Freezer 1', 'temperature': 4})
    assert r.status_code == 400
    assert 'error' in r.json()


def test_archive_needs_reported_or_disposed(client: TestClient) -> None:
    sid = _create(client)
    assert client.post(f'/samples/{sid}/archive').status_code == 409


def test_archived_sample_is_read_only(client: TestClient) -> None:
    sid = _create(client)
    assert client.post(f'/samples/{sid}/start').status_code == 200
    assert client.post(f'/samples/{sid}/report').status_code == 200
    assert client.post(f'/samples/{sid}/archive').status_code == 200
    assert client.patch(f'/samples/{sid}', json={'location': 'Shelf 2'}).status_code == 409
    assert client.post(f'/samples/{sid}/dispose').status_code == 409


def test_restore_brings_back(client: TestClient) -> None:
    sid = _create(client)
    assert client.post(f'/samples/{sid}/start').status_code == 200
    assert client.post(f'/samples/{sid}/report').status_code == 200
    assert client.post(f'/samples/{sid}/archive').status_code == 200
    assert client.post(f'/samples/{sid}/restore').status_code == 200
    assert client.patch(f'/samples/{sid}', json={'location': 'Shelf 2'}).status_code == 200


def test_disposed_sample_cannot_change(client: TestClient) -> None:
    sid = _create(client)
    assert client.post(f'/samples/{sid}/dispose').status_code == 200
    assert client.patch(f'/samples/{sid}', json={'location': 'Shelf 2'}).status_code == 409
