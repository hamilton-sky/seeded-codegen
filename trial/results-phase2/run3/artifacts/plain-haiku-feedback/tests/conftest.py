from collections.abc import Iterator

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
