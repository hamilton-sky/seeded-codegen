from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from server.app import DIST, create_app
from server.db import make_engine, migrate


def test_migrations_build_the_schema(tmp_path: object) -> None:
    engine = make_engine()
    migrate(engine)
    client = TestClient(create_app(engine))
    assert client.get("/vans").json() == []
    assert client.get("/readings").json() == {"items": [], "total": 0}


@pytest.mark.skipif(not (DIST / "index.html").is_file(), reason="UI not built")
def test_ui_is_served() -> None:
    client = TestClient(create_app())
    for path in ("/ui/", "/ui/vans", "/ui/readings/new", "/ui/vans/abc/edit"):
        r = client.get(path)
        assert r.status_code == 200, path
        assert '<div id="root">' in r.text
    assert client.get("/ui/missing.js").status_code == 404
