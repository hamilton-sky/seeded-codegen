"""HTTP tests of the registry rules, run against an in-memory database through FastAPI's TestClient."""

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    engine = make_engine("sqlite://")
    migrate(engine)
    with TestClient(create_app(engine, tmp_path / "no-ui")) as test_client:
        yield test_client


def _course(client: TestClient, code: str = "MATH-201", **overrides: Any) -> str:
    body: dict[str, Any] = {
        "code": code,
        "title": "Linear algebra",
        "department": "math",
        "level": 200,
        "credits": 3,
        "capacity": 1,
    }
    body.update(overrides)
    response = client.post("/courses", json=body)
    assert response.status_code == 201, response.text
    result: str = response.json()["id"]
    return result


def _student(client: TestClient, email: str = "ada@example.edu", year: int = 1) -> str:
    response = client.post("/students", json={"fullName": "Ada Park", "email": email, "year": year})
    assert response.status_code == 201, response.text
    result: str = response.json()["id"]
    return result


def test_root_redirects_to_ui(client: TestClient) -> None:
    response = client.get("/", follow_redirects=False)
    assert response.status_code in (302, 307)
    assert response.headers["location"] == "/ui/"


def test_unknown_route_is_json_404(client: TestClient) -> None:
    response = client.get("/nothing-here")
    assert response.status_code == 404
    assert "error" in response.json()


def test_course_validation_and_duplicate_code(client: TestClient) -> None:
    _course(client)
    bad = client.post("/courses", json={"code": "X-1", "title": "T", "department": "math", "level": 99, "credits": 3, "capacity": 1})
    assert bad.status_code == 400
    assert "error" in bad.json()
    dup = client.post("/courses", json={"code": "MATH-201", "title": "T", "department": "math", "level": 200, "credits": 3, "capacity": 1})
    assert dup.status_code == 409


def test_waitlist_promotes_oldest_on_drop(client: TestClient) -> None:
    course = _course(client)
    first = _student(client, "a@example.edu")
    second = _student(client, "b@example.edu")
    third = _student(client, "c@example.edu")
    seat = client.post("/enrolments", json={"courseId": course, "studentId": first}).json()
    waiting_1 = client.post("/enrolments", json={"courseId": course, "studentId": second}).json()
    waiting_2 = client.post("/enrolments", json={"courseId": course, "studentId": third}).json()
    assert (seat["status"], waiting_1["status"], waiting_2["status"]) == ("enrolled", "waitlisted", "waitlisted")

    dropped = client.post(f"/enrolments/{seat['id']}/drop")
    assert dropped.status_code == 200
    assert dropped.json()["status"] == "dropped"
    assert client.get(f"/enrolments/{waiting_1['id']}").json()["status"] == "enrolled"
    assert client.get(f"/enrolments/{waiting_2['id']}").json()["status"] == "waitlisted"
    assert client.post(f"/enrolments/{seat['id']}/drop").status_code == 409


def test_senior_course_needs_third_year(client: TestClient) -> None:
    course = _course(client, code="PHYS-401", department="physics", level=401)
    junior = _student(client, "j@example.edu", year=2)
    response = client.post("/enrolments", json={"courseId": course, "studentId": junior})
    assert response.status_code == 409


def test_credit_limit_is_18(client: TestClient) -> None:
    student = _student(client)
    for index in range(6):
        course = _course(client, code=f"ART-{100 + index}", department="art", level=100, credits=3, capacity=5)
        assert client.post("/enrolments", json={"courseId": course, "studentId": student}).status_code == 201
    extra = _course(client, code="ART-999", department="art", level=100, credits=1, capacity=5)
    assert client.post("/enrolments", json={"courseId": extra, "studentId": student}).status_code == 409


def test_archive_refused_while_waiting_and_only_from_closed(client: TestClient) -> None:
    course = _course(client)
    a = _student(client, "a@example.edu")
    b = _student(client, "b@example.edu")
    client.post("/enrolments", json={"courseId": course, "studentId": a})
    client.post("/enrolments", json={"courseId": course, "studentId": b})
    assert client.post(f"/courses/{course}/archive").status_code == 409
    assert client.post(f"/courses/{course}/close").status_code == 200
    assert client.post(f"/courses/{course}/archive").status_code == 409


def test_course_with_sign_ups_cannot_be_deleted(client: TestClient) -> None:
    course = _course(client)
    student = _student(client)
    client.post("/enrolments", json={"courseId": course, "studentId": student})
    assert client.delete(f"/courses/{course}").status_code == 409


def test_courses_listed_by_code_with_paging(client: TestClient) -> None:
    for code in ("ZZZ-1", "AAA-1", "MMM-1"):
        _course(client, code=code)
    page = client.get("/courses", params={"limit": 2, "offset": 0}).json()
    assert page["total"] == 3
    assert [item["code"] for item in page["items"]] == ["AAA-1", "MMM-1"]
