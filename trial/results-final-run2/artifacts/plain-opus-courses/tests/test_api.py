from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
import uvicorn
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


@pytest.fixture
def client() -> Iterator[TestClient]:
    engine = make_engine(None)
    migrate(engine)
    with TestClient(create_app(engine)) as c:
        yield c


def course(c: TestClient, code: str = "MATH-201", **over: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "code": code,
        "title": "Linear algebra",
        "department": "math",
        "level": 201,
        "credits": 3,
        "capacity": 2,
    }
    body.update(over)
    r = c.post("/courses", json=body)
    assert r.status_code == 201, r.text
    return dict(r.json())


def student(c: TestClient, email: str, year: int = 2) -> dict[str, Any]:
    r = c.post("/students", json={"fullName": "Ada " + email, "email": email, "year": year})
    assert r.status_code == 201, r.text
    return dict(r.json())


def sign_up(c: TestClient, course_id: str, student_id: str) -> Any:
    return c.post("/enrolments", json={"courseId": course_id, "studentId": student_id})


def test_course_crud_and_errors(client: TestClient) -> None:
    c = course(client)
    assert c["status"] == "open" and c["enrolledCount"] == 0 and c["waitlistCount"] == 0
    assert client.post("/courses", json={**c, "id": None}).status_code == 409
    r = client.post("/courses", json={"code": "X", "title": "t", "department": "music",
                                      "level": 100, "credits": 1, "capacity": 1})
    assert r.status_code == 400 and "error" in r.json()
    assert client.post("/courses", json={"code": "Y"}).status_code == 400
    assert client.get("/courses/nope").status_code == 404
    assert client.get("/courses/nope").json()["error"]
    r = client.patch(f"/courses/{c['id']}", json={"title": "Algebra", "status": "archived"})
    assert r.status_code == 200 and r.json()["title"] == "Algebra" and r.json()["status"] == "open"
    assert client.delete(f"/courses/{c['id']}").status_code == 204
    assert client.get("/nothing").status_code == 404


def test_pagination_and_filters(client: TestClient) -> None:
    for i in range(12):
        course(client, f"C-{i:02d}", department="art" if i % 2 else "math")
    page = client.get("/courses").json()
    assert page["total"] == 12 and len(page["items"]) == 10
    assert page["items"][0]["code"] == "C-00"
    page2 = client.get("/courses?offset=10&limit=10").json()
    assert len(page2["items"]) == 2
    assert client.get("/courses?department=art").json()["total"] == 6
    assert client.get("/courses?level=abc").status_code == 400


def test_waitlist_flow(client: TestClient) -> None:
    c = course(client)
    a, b, d = (student(client, f"{n}@x.edu") for n in "abd")
    ea = sign_up(client, c["id"], a["id"]).json()
    eb = sign_up(client, c["id"], b["id"]).json()
    ed = sign_up(client, c["id"], d["id"]).json()
    assert [ea["status"], eb["status"], ed["status"]] == ["enrolled", "enrolled", "waitlisted"]
    assert client.get(f"/courses/{c['id']}").json()["waitlistCount"] == 1
    r = client.post(f"/enrolments/{ea['id']}/drop")
    assert r.status_code == 200 and r.json()["status"] == "dropped"
    assert client.get(f"/enrolments/{ed['id']}").json()["status"] == "enrolled"
    assert client.post(f"/enrolments/{ea['id']}/drop").status_code == 409
    assert client.delete(f"/courses/{c['id']}").status_code == 409
    listed = client.get(f"/courses/{c['id']}/enrolments").json()
    assert [e["id"] for e in listed] == [ea["id"], eb["id"], ed["id"]]
    assert client.get("/courses/nope/enrolments").status_code == 404


def test_capacity_changes(client: TestClient) -> None:
    c = course(client, capacity=1)
    ids = [student(client, f"s{i}@x.edu")["id"] for i in range(3)]
    rows = [sign_up(client, c["id"], s).json() for s in ids]
    assert [r["status"] for r in rows] == ["enrolled", "waitlisted", "waitlisted"]
    r = client.patch(f"/courses/{c['id']}", json={"capacity": 2}).json()
    assert r["enrolledCount"] == 2 and r["waitlistCount"] == 1
    assert client.get(f"/enrolments/{rows[1]['id']}").json()["status"] == "enrolled"
    r = client.patch(f"/courses/{c['id']}", json={"capacity": 1}).json()
    assert r["enrolledCount"] == 2
    client.post(f"/enrolments/{rows[0]['id']}/drop")
    assert client.get(f"/enrolments/{rows[2]['id']}").json()["status"] == "waitlisted"


def test_rules(client: TestClient) -> None:
    senior = course(client, "PHYS-401", level=401, department="physics")
    s1 = student(client, "first@x.edu", year=1)
    assert sign_up(client, senior["id"], s1["id"]).status_code == 409
    assert sign_up(client, "nope", s1["id"]).status_code == 400
    for i in range(3):
        cc = course(client, f"H-{i}", credits=6, department="history")
        assert sign_up(client, cc["id"], s1["id"]).status_code == 201
    extra = course(client, "ART-100", credits=1, department="art")
    assert sign_up(client, extra["id"], s1["id"]).status_code == 409
    me = client.get(f"/students/{s1['id']}").json()
    assert me["enrolledCount"] == 3
    assert client.post("/students", json={"fullName": "x", "email": "first@x.edu", "year": 1}).status_code == 409


def test_status_moves(client: TestClient) -> None:
    c = course(client, capacity=1)
    a, b = student(client, "a@x.edu"), student(client, "b@x.edu")
    sign_up(client, c["id"], a["id"])
    eb = sign_up(client, c["id"], b["id"]).json()
    assert client.post(f"/courses/{c['id']}/archive").status_code == 409
    assert client.post(f"/courses/{c['id']}/close").json()["status"] == "closed"
    assert sign_up(client, c["id"], student(client, "z@x.edu")["id"]).status_code == 409
    assert client.post(f"/courses/{c['id']}/archive").status_code == 409
    client.post(f"/enrolments/{eb['id']}/drop")
    assert client.post(f"/courses/{c['id']}/archive").json()["status"] == "archived"
    assert client.post(f"/courses/{c['id']}/reopen").status_code == 409


def test_delete_student_frees_seat(client: TestClient) -> None:
    c = course(client, capacity=1)
    a, b = student(client, "a@x.edu"), student(client, "b@x.edu")
    sign_up(client, c["id"], a["id"])
    eb = sign_up(client, c["id"], b["id"]).json()
    assert client.delete(f"/students/{a['id']}").status_code == 204
    assert client.get(f"/enrolments/{eb['id']}").json()["status"] == "enrolled"
    assert client.get(f"/enrolments?studentId={a['id']}").json() == []


def test_ui_routes(client: TestClient) -> None:
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307) and r.headers["location"] == "/ui/"


def test_serves_built_ui(tmp_path: Path) -> None:
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>app</html>")
    (tmp_path / "assets" / "a.js").write_text("console.log(1)")
    engine = make_engine(None)
    migrate(engine)
    with TestClient(create_app(engine, dist=tmp_path)) as c:
        assert c.get("/ui/").text == "<html>app</html>"
        assert c.get("/ui/courses/abc/edit").text == "<html>app</html>"
        assert c.get("/ui/assets/a.js").text == "console.log(1)"
        missing = c.get("/ui/nope.js")
        assert missing.status_code == 404 and "error" in missing.json()


def test_main_starts_on_port(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import server.main as entry

    seen: dict[str, Any] = {}

    def fake_run(app: Any, **kwargs: Any) -> None:
        seen.update(kwargs)
        with TestClient(app) as c:
            seen["status"] = c.get("/courses").status_code

    monkeypatch.setenv("PORT", "4321")
    monkeypatch.setenv("SQLITE_PATH", str(tmp_path / "app.db"))
    monkeypatch.setattr(uvicorn, "run", fake_run)
    entry.main()
    assert seen["port"] == 4321 and seen["status"] == 200
    assert (tmp_path / "app.db").exists()


def test_error_shapes(client: TestClient) -> None:
    r = client.post("/courses", content=b"garbage", headers={"content-type": "application/json"})
    assert r.status_code == 400 and isinstance(r.json()["error"], str)
    r = client.post("/courses", json={"code": "X", "title": "t", "department": "art",
                                      "level": "150", "credits": 1, "capacity": 1})
    assert r.status_code == 400
    r = client.post("/courses", json={"code": "X", "title": "t", "department": "art",
                                      "level": 150, "credits": 1.5, "capacity": 1})
    assert r.status_code == 400
    r = client.put("/courses")
    assert r.status_code == 405 and "error" in r.json()
    c = course(client)
    r = client.patch(f"/courses/{c['id']}", json={"title": None})
    assert r.status_code == 400
    r = client.post("/students", json={"fullName": "A", "email": "not-an-email", "year": 1})
    assert r.status_code == 400
    r = client.post("/students", json={"fullName": "A", "email": "a@x.edu", "year": 5})
    assert r.status_code == 400
