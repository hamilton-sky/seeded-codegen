from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


@pytest.fixture
def client() -> Iterator[TestClient]:
    engine = make_engine(":memory:")
    migrate(engine)
    with TestClient(create_app(engine)) as test_client:
        yield test_client


def make_ingredient(client: TestClient, name: str = "Flour", cost: float = 2.0) -> dict[str, Any]:
    res = client.post("/ingredients", json={"name": name, "unit": "kg", "costPerUnit": cost})
    assert res.status_code == 201, res.text
    body: dict[str, Any] = res.json()
    return body


def make_dish(client: TestClient, name: str = "Bread", price: float = 10.0) -> dict[str, Any]:
    res = client.post("/dishes", json={"name": name, "section": "main", "price": price})
    assert res.status_code == 201, res.text
    body: dict[str, Any] = res.json()
    return body


def test_root_redirects_to_ui(client: TestClient) -> None:
    res = client.get("/", follow_redirects=False)
    assert res.status_code in (307, 308)
    assert res.headers["location"] == "/ui/"


def test_unknown_id_and_route_are_json_404(client: TestClient) -> None:
    res = client.get("/ingredients/nope")
    assert res.status_code == 404
    assert "error" in res.json()
    res = client.get("/nothing-here")
    assert res.status_code == 404
    assert "error" in res.json()


def test_bad_input_is_400_with_error(client: TestClient) -> None:
    res = client.post("/ingredients", json={"name": "Salt", "unit": "kg", "costPerUnit": 1.234})
    assert res.status_code == 400
    assert "error" in res.json()
    res = client.post("/ingredients", json={"name": "Salt", "unit": "g", "costPerUnit": 1})
    assert res.status_code == 400


def test_duplicate_ingredient_name_is_409(client: TestClient) -> None:
    make_ingredient(client)
    res = client.post("/ingredients", json={"name": "Flour", "unit": "kg", "costPerUnit": 1})
    assert res.status_code == 409


def test_dish_cost_margin_and_price_changes_flow_through(client: TestClient) -> None:
    flour = make_ingredient(client, "Flour", 2.0)
    dish = make_dish(client, "Bread", 10.0)
    res = client.post(
        "/dish-lines",
        json={"dishId": dish["id"], "ingredientId": flour["id"], "quantity": 0.125},
    )
    assert res.status_code == 201, res.text
    assert res.json()["lineCost"] == 0.25

    got = client.get(f"/dishes/{dish['id']}").json()
    assert got["cost"] == 0.25
    assert got["margin"] == 97.5
    assert got["lowMargin"] is False
    assert got["lineCount"] == 1

    res = client.patch(f"/ingredients/{flour['id']}", json={"costPerUnit": 40})
    assert res.status_code == 200
    got = client.get(f"/dishes/{dish['id']}").json()
    assert got["cost"] == 5.0
    assert got["margin"] == 50.0
    assert got["lowMargin"] is True


def test_publish_rules(client: TestClient) -> None:
    dish = make_dish(client, "Soup", 5.0)
    res = client.post(f"/dishes/{dish['id']}/publish")
    assert res.status_code == 409  # no recipe

    flour = make_ingredient(client, "Stock", 1.0)
    client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": flour["id"], "quantity": 1})
    res = client.post(f"/dishes/{dish['id']}/publish")
    assert res.status_code == 200
    assert res.json()["status"] == "on-menu"

    res = client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": flour["id"] + "x", "quantity": 1})
    assert res.status_code == 400
    line_id = client.get(f"/dishes/{dish['id']}/dish-lines").json()[0]["id"]
    res = client.patch(f"/dish-lines/{line_id}", json={"quantity": 2})
    assert res.status_code == 409
    res = client.delete(f"/dishes/{dish['id']}")
    assert res.status_code == 409


def test_dish_filters_and_search(client: TestClient) -> None:
    make_dish(client, "Apple tart", 8.0)
    make_dish(client, "Beef stew", 20.0)
    res = client.get("/dishes", params={"q": "TART"})
    assert [d["name"] for d in res.json()] == ["Apple tart"]
    res = client.get("/dishes", params={"price.gte": 10})
    assert [d["name"] for d in res.json()] == ["Beef stew"]
    res = client.get("/dishes", params={"section": "bogus"})
    assert res.status_code == 400


def test_ingredient_in_use_cannot_be_deleted(client: TestClient) -> None:
    flour = make_ingredient(client)
    dish = make_dish(client)
    client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": flour["id"], "quantity": 2})
    assert client.delete(f"/ingredients/{flour['id']}").status_code == 409
    assert client.delete(f"/dishes/{dish['id']}").status_code == 204
    assert client.delete(f"/ingredients/{flour['id']}").status_code == 204
