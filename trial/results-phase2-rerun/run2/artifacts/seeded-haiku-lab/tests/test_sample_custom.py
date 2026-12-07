'''Hand-written tests for Sample's hooks (beforeCreate, beforeUpdate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest).
'''

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db

SAMPLE = {'kind': 'blood', 'collectedAt': '2026-11-30T14:05:00Z', 'location': 'Freezer 3', 'temperature': -80}


@pytest.fixture(scope='module')
def client() -> Iterator[TestClient]:
    '''The app on its own in-memory database.'''
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def new_sample(client: TestClient, **changes: object) -> dict:
    r = client.post('/samples', json={**SAMPLE, **changes})
    assert r.status_code == 201, r.text
    return r.json()


def test_hooks_loaded(client: TestClient) -> None:
    'Sample: the app starts with its hooks loaded'
    assert client.get('/samples').status_code == 200


def test_collected_in_future_refused(client: TestClient) -> None:
    r = client.post('/samples', json={**SAMPLE, 'collectedAt': '2999-01-01T00:00:00Z'})
    assert r.status_code == 400
    assert 'future' in r.json()['error']


def test_archived_sample_cannot_change(client: TestClient) -> None:
    s = new_sample(client, location='Shelf A')
    assert client.post(f"/samples/{s['id']}/start").status_code == 200
    assert client.post(f"/samples/{s['id']}/report").status_code == 200
    assert client.post(f"/samples/{s['id']}/archive").status_code == 200
    r = client.patch(f"/samples/{s['id']}", json={'location': 'Shelf B'})
    assert r.status_code == 409


def test_collection_time_cannot_pass_a_handling(client: TestClient) -> None:
    s = new_sample(client, location='Shelf C')
    h = client.post('/handlings', json={'sampleId': s['id'], 'handledBy': 'Ann', 'handledAt': '2026-11-30T15:00:00Z', 'step': 'received'})
    assert h.status_code == 201, h.text
    r = client.patch(f"/samples/{s['id']}", json={'collectedAt': '2026-12-01T10:00:00Z'})
    assert r.status_code == 409
