from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


def make_client() -> TestClient:
    engine = make_engine(None)
    migrate(engine)
    return TestClient(create_app(engine))


def body(response: Any) -> dict[str, Any]:
    data: dict[str, Any] = response.json()
    return data


def add_course(client: TestClient, code: str, capacity: int = 1, level: int = 200) -> dict[str, Any]:
    response = client.post(
        "/courses",
        json={
            "code": code,
            "title": "A course",
            "department": "math",
            "level": level,
            "credits": 3,
            "capacity": capacity,
        },
    )
    assert response.status_code == 201, response.text
    return body(response)


def add_student(client: TestClient, email: str, year: int = 1) -> dict[str, Any]:
    response = client.post(
        "/students", json={"fullName": "Ada Park", "email": email, "year": year}
    )
    assert response.status_code == 201, response.text
    return body(response)


def sign_up(client: TestClient, course_id: str, student_id: str) -> Any:
    return client.post("/enrolments", json={"courseId": course_id, "studentId": student_id})


def test_seats_then_waitlist_and_drop_promotes_the_oldest() -> None:
    client = make_client()
    course = add_course(client, "MATH-201", capacity=1)
    first = body(sign_up(client, course["id"], add_student(client, "a@x.edu")["id"]))
    second = body(sign_up(client, course["id"], add_student(client, "b@x.edu")["id"]))
    third = body(sign_up(client, course["id"], add_student(client, "c@x.edu")["id"]))
    assert [first["status"], second["status"], third["status"]] == [
        "enrolled",
        "waitlisted",
        "waitlisted",
    ]

    assert body(client.post(f"/enrolments/{first['id']}/drop"))["status"] == "dropped"
    assert body(client.get(f"/enrolments/{second['id']}"))["status"] == "enrolled"
    shown = body(client.get(f"/courses/{course['id']}"))
    assert (shown["enrolledCount"], shown["waitlistCount"]) == (1, 1)


def test_closed_course_takes_no_sign_ups_and_archive_waits_for_waitlist() -> None:
    client = make_client()
    course = add_course(client, "HIST-101", capacity=0)
    student = add_student(client, "d@x.edu")
    assert body(client.post(f"/courses/{course['id']}/close"))["status"] == "closed"
    assert sign_up(client, course["id"], student["id"]).status_code == 409

    client.post(f"/courses/{course['id']}/reopen")
    assert sign_up(client, course["id"], student["id"]).status_code == 201
    assert client.post(f"/courses/{course['id']}/close").status_code == 200
    assert client.post(f"/courses/{course['id']}/archive").status_code == 409


def test_year_and_credit_rules_refuse_sign_ups() -> None:
    client = make_client()
    advanced = add_course(client, "PHYS-401", level=400)
    junior = add_student(client, "j@x.edu", year=2)
    assert sign_up(client, advanced["id"], junior["id"]).status_code == 409

    student = add_student(client, "s@x.edu", year=3)
    for number in range(6):
        course = add_course(client, f"ART-{100 + number}", capacity=5)
        assert sign_up(client, course["id"], student["id"]).status_code == 201
    seventh = add_course(client, "ART-200", capacity=5)
    assert sign_up(client, seventh["id"], student["id"]).status_code == 409


def test_errors_are_json_with_error_field() -> None:
    client = make_client()
    response = client.get("/courses/nope")
    assert response.status_code == 404
    assert "error" in body(response)
    bad = client.post("/courses", json={"code": "X-1"})
    assert bad.status_code == 400
    assert "error" in body(bad)
    unknown = sign_up(client, "nope", "nope")
    assert unknown.status_code == 400
    assert client.get("/no/such/route").status_code == 404


def test_root_redirects_to_ui() -> None:
    client = make_client()
    response = client.get("/", follow_redirects=False)
    assert response.status_code in (302, 307)
    assert response.headers["location"] == "/ui/"
