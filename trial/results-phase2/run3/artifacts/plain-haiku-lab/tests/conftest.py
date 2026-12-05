from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


@pytest.fixture
def client() -> Iterator[TestClient]:
    engine = make_engine("sqlite://")
    migrate(engine)
    with TestClient(create_app(engine)) as test_client:
        yield test_client


def sample_body(**changes: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "kind": "blood",
        "collectedAt": "2026-11-30T14:05:00Z",
        "location": "Freezer 2, shelf B",
        "temperature": -80,
        "notes": "left arm",
    }
    body.update(changes)
    return body


def make_sample(client: TestClient, **changes: Any) -> dict[str, Any]:
    response = client.post("/samples", json=sample_body(**changes))
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()
    return data
