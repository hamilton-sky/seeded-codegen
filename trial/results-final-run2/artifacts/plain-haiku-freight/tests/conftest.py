"""Shared fixtures: each test gets its own in-memory database, migrated to the latest schema."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import MEMORY_URL, make_engine, migrate


@pytest.fixture
def client() -> Iterator[TestClient]:
    engine = make_engine(MEMORY_URL)
    migrate(engine)
    with TestClient(create_app(engine)) as test_client:
        yield test_client
