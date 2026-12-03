from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.static import DIST

built = pytest.mark.skipif(
    not (DIST / "index.html").is_file(), reason="the UI has not been built"
)


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app()) as c:
        yield c


@built
def test_ui_index_for_client_routes(client: TestClient) -> None:
    for path in ("/ui/", "/ui/courses", "/ui/courses/new", "/ui/students/abc/edit"):
        r = client.get(path)
        assert r.status_code == 200, path
        assert '<div id="root">' in r.text


@built
def test_ui_assets_and_missing_files(client: TestClient) -> None:
    index = client.get("/ui/").text
    asset = index.split('src="')[1].split('"')[0]
    assert client.get(asset).status_code == 200
    missing = client.get("/ui/assets/nope.js")
    assert missing.status_code == 404 and "error" in missing.json()
