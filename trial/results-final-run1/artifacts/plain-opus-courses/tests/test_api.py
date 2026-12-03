from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app()) as c:
        yield c


def course(c: TestClient, code: str = "MATH-201", **kw: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "code": code,
        "title": "Linear algebra",
        "department": "math",
        "level": 201,
        "credits": 4,
        "capacity": 2,
    }
    body.update(kw)
    r = c.post("/courses", json=body)
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    return data


def student(c: TestClient, email: str, year: int = 2) -> dict[str, Any]:
    r = c.post("/students", json={"fullName": "Ada Park", "email": email, "year": year})
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    return data


def signup(c: TestClient, cid: str, sid: str) -> Any:
    return c.post("/enrolments", json={"courseId": cid, "studentId": sid})


def test_root_redirects(client: TestClient) -> None:
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert r.headers["location"] == "/ui/"


def test_course_crud_and_validation(client: TestClient) -> None:
    c = course(client, status="closed")
    assert c["status"] == "open"
    assert c["enrolledCount"] == 0 and c["waitlistCount"] == 0
    assert client.post("/courses", json={"code": "X"}).status_code == 400
    bad = client.post(
        "/courses",
        json={"code": "A", "title": "t", "department": "bio", "level": 1, "credits": 9, "capacity": 1},
    )
    assert bad.status_code == 400 and "error" in bad.json()
    dup = client.post(
        "/courses",
        json={"code": "MATH-201", "title": "t", "department": "math", "level": 100, "credits": 1, "capacity": 1},
    )
    assert dup.status_code == 409
    assert client.get("/courses/nope").status_code == 404
    assert client.get("/courses/nope").json()["error"]
    r = client.patch(f"/courses/{c['id']}", json={"title": "LA"})
    assert r.status_code == 200 and r.json()["title"] == "LA"
    assert client.delete(f"/courses/{c['id']}").status_code == 204
    assert client.get(f"/courses/{c['id']}").status_code == 404


def test_course_pages_and_filters(client: TestClient) -> None:
    for i in range(12):
        course(client, f"C-{i:02d}", level=100 + i, department="art" if i % 2 else "math")
    page = client.get("/courses").json()
    assert page["total"] == 12 and len(page["items"]) == 10
    assert page["items"][0]["code"] == "C-00"
    rest = client.get("/courses?offset=10&limit=10").json()
    assert [x["code"] for x in rest["items"]] == ["C-10", "C-11"]
    assert client.get("/courses?department=art").json()["total"] == 6
    assert client.get("/courses?level=105").json()["total"] == 1


def test_moves(client: TestClient) -> None:
    c = course(client)
    cid = c["id"]
    assert client.post(f"/courses/{cid}/reopen").status_code == 409
    assert client.post(f"/courses/{cid}/archive").status_code == 409
    assert client.post(f"/courses/{cid}/close").json()["status"] == "closed"
    assert client.post(f"/courses/{cid}/reopen").json()["status"] == "open"
    client.post(f"/courses/{cid}/close")
    assert client.post(f"/courses/{cid}/archive").json()["status"] == "archived"
    assert client.post(f"/courses/{cid}/reopen").status_code == 409


def test_waitlist_flow(client: TestClient) -> None:
    c = course(client, capacity=1)
    s1, s2, s3 = (student(client, f"s{i}@x.edu") for i in range(3))
    e1 = signup(client, c["id"], s1["id"]).json()
    e2 = signup(client, c["id"], s2["id"]).json()
    e3 = signup(client, c["id"], s3["id"]).json()
    assert [e1["status"], e2["status"], e3["status"]] == ["enrolled", "waitlisted", "waitlisted"]
    assert signup(client, c["id"], s1["id"]).status_code == 409
    got = client.get(f"/courses/{c['id']}").json()
    assert got["enrolledCount"] == 1 and got["waitlistCount"] == 2
    # Waiting list blocks archiving.
    client.post(f"/courses/{c['id']}/close")
    assert client.post(f"/courses/{c['id']}/archive").status_code == 409
    client.post(f"/courses/{c['id']}/reopen")
    r = client.post(f"/enrolments/{e1['id']}/drop")
    assert r.status_code == 200 and r.json()["status"] == "dropped"
    assert client.post(f"/enrolments/{e1['id']}/drop").status_code == 409
    assert client.get(f"/enrolments/{e2['id']}").json()["status"] == "enrolled"
    # Dropping from the waiting list gives nobody a seat.
    client.post(f"/enrolments/{e3['id']}/drop")
    got = client.get(f"/courses/{c['id']}").json()
    assert got["enrolledCount"] == 1 and got["waitlistCount"] == 0
    # A course with sign-ups cannot be deleted.
    assert client.delete(f"/courses/{c['id']}").status_code == 409
    lst = client.get(f"/courses/{c['id']}/enrolments").json()
    assert [x["id"] for x in lst] == [e1["id"], e2["id"], e3["id"]]
    assert client.get("/courses/nope/enrolments").status_code == 404
    assert len(client.get("/enrolments?status=dropped").json()) == 2


def test_capacity_changes(client: TestClient) -> None:
    c = course(client, capacity=2)
    ss = [student(client, f"p{i}@x.edu") for i in range(4)]
    es = [signup(client, c["id"], s["id"]).json() for s in ss]
    assert [e["status"] for e in es] == ["enrolled", "enrolled", "waitlisted", "waitlisted"]
    r = client.patch(f"/courses/{c['id']}", json={"capacity": 3})
    assert r.json()["enrolledCount"] == 3 and r.json()["waitlistCount"] == 1
    r = client.patch(f"/courses/{c['id']}", json={"capacity": 1})
    assert r.json()["enrolledCount"] == 3
    client.post(f"/enrolments/{es[0]['id']}/drop")
    assert client.get(f"/enrolments/{es[3]['id']}").json()["status"] == "waitlisted"


def test_rules(client: TestClient) -> None:
    hard = course(client, "MATH-401", level=401)
    first = student(client, "f@x.edu", year=1)
    assert signup(client, hard["id"], first["id"]).status_code == 409
    senior = student(client, "s@x.edu", year=3)
    assert signup(client, hard["id"], senior["id"]).status_code == 201
    big = [course(client, f"BIG-{i}", credits=6, capacity=5) for i in range(3)]
    for b in big[:2]:
        assert signup(client, b["id"], senior["id"]).status_code == 201
    assert signup(client, big[2]["id"], senior["id"]).status_code == 409  # 4+6+6+6 > 18
    closed = course(client, "ART-100", department="art", level=100)
    client.post(f"/courses/{closed['id']}/close")
    assert signup(client, closed["id"], first["id"]).status_code == 409
    assert signup(client, "nope", first["id"]).status_code == 400
    me = client.get(f"/students/{senior['id']}").json()
    assert me["enrolledCount"] == 3 and me["waitlistCount"] == 0


def test_students(client: TestClient) -> None:
    s = student(client, "a@x.edu", year=4)
    assert client.post("/students", json={"fullName": "B", "email": "a@x.edu", "year": 1}).status_code == 409
    assert client.post("/students", json={"fullName": "B", "email": "nope", "year": 1}).status_code == 400
    assert client.post("/students", json={"fullName": "B", "email": "b@x.edu", "year": 5}).status_code == 400
    assert len(client.get("/students?year=4").json()) == 1
    assert client.get("/students?year=1").json() == []
    c = course(client, capacity=1)
    other = student(client, "o@x.edu")
    signup(client, c["id"], s["id"])
    e = signup(client, c["id"], other["id"]).json()
    assert e["status"] == "waitlisted"
    assert client.delete(f"/students/{s['id']}").status_code == 204
    assert client.get(f"/enrolments/{e['id']}").json()["status"] == "enrolled"
    assert client.get(f"/students/{s['id']}/enrolments").status_code == 404


def test_unknown_route_is_json(client: TestClient) -> None:
    r = client.get("/nothing-here")
    assert r.status_code == 404 and "error" in r.json()
