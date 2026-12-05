from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from server.app import DIST, create_app
from server.db import make_engine


@pytest.mark.skipif(not (DIST / "index.html").is_file(), reason="UI not built")
def test_ui_routes_serve_index() -> None:
    with TestClient(create_app(make_engine(""))) as client:
        for path in ("/ui/", "/ui/feedback", "/ui/feedback/new", "/ui/topics/abc/edit"):
            r = client.get(path)
            assert r.status_code == 200, path
            assert '<div id="root">' in r.text
        assert client.get("/ui/assets/missing.js").status_code == 404
        assert client.get("/nope").json() == {"error": "Not Found"}
        r = client.get("/feedback/nope")
        assert r.status_code == 404 and "error" in r.json()
