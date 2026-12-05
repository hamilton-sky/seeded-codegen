from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


@pytest.fixture
def client() -> Iterator[TestClient]:
    engine = make_engine(None)
    migrate(engine)
    with TestClient(create_app(engine)) as test_client:
        yield test_client


def ingredient(client: TestClient, name: str = "Flour", unit: str = "kg", cost: float = 2.0) -> dict[str, Any]:
    res = client.post("/ingredients", json={"name": name, "unit": unit, "costPerUnit": cost})
    assert res.status_code == 201, res.text
    return res.json()  # type: ignore[no-any-return]


def dish(client: TestClient, name: str = "Soup", price: float = 10.0) -> dict[str, Any]:
    res = client.post("/dishes", json={"name": name, "section": "starter", "price": price})
    assert res.status_code == 201, res.text
    return res.json()  # type: ignore[no-any-return]


def test_root_redirects_to_ui(client: TestClient) -> None:
    res = client.get("/", follow_redirects=False)
    assert res.status_code in (307, 302)
    assert res.headers["location"] == "/ui/"


def test_ingredient_names_are_unique_without_case(client: TestClient) -> None:
    ingredient(client, "Flour")
    res = client.post("/ingredients", json={"name": "flour", "unit": "kg", "costPerUnit": 1})
    assert res.status_code == 409
    assert "error" in res.json()


def test_bad_money_is_400(client: TestClient) -> None:
    res = client.post("/ingredients", json={"name": "Salt", "unit": "kg", "costPerUnit": 1.234})
    assert res.status_code == 400
    assert "error" in res.json()


def test_unknown_id_is_404_json(client: TestClient) -> None:
    res = client.get("/dishes/nope")
    assert res.status_code == 404
    assert res.json()["error"]


def test_cost_margin_and_floor(client: TestClient) -> None:
    flour = ingredient(client, "Flour", "kg", 2.5)
    soup = dish(client, "Soup", 10.0)
    res = client.post("/dish-lines", json={"dishId": soup["id"], "ingredientId": flour["id"], "quantity": 0.125})
    assert res.status_code == 201, res.text
    assert res.json()["lineCost"] == 0.31  # 0.125 * 2.50 = 0.3125, rounded to the cent
    got = client.get(f"/dishes/{soup['id']}").json()
    assert got["cost"] == 0.31
    assert got["margin"] == 96.9  # (10 - 0.31) / 10 * 100 = 96.90
    assert got["lowMargin"] is False


def test_price_change_reaches_dish(client: TestClient) -> None:
    flour = ingredient(client, "Flour", "kg", 2.0)
    soup = dish(client, "Soup", 10.0)
    client.post("/dish-lines", json={"dishId": soup["id"], "ingredientId": flour["id"], "quantity": 1})
    client.patch(f"/ingredients/{flour['id']}", json={"costPerUnit": 4.0})
    got = client.get(f"/dishes/{soup['id']}").json()
    assert got["cost"] == 4.0
    assert got["margin"] == 60.0
    assert got["lowMargin"] is True


def test_publish_rules(client: TestClient) -> None:
    soup = dish(client, "Soup", 10.0)
    assert client.post(f"/dishes/{soup['id']}/publish").status_code == 409  # no recipe
    flour = ingredient(client, "Flour", "kg", 6.0)
    client.post("/dish-lines", json={"dishId": soup["id"], "ingredientId": flour["id"], "quantity": 1})
    assert client.post(f"/dishes/{soup['id']}/publish").status_code == 409  # margin below floor
    client.patch(f"/dishes/{soup['id']}", json={"price": 20.0})
    res = client.post(f"/dishes/{soup['id']}/publish")
    assert res.status_code == 200
    assert res.json()["status"] == "on-menu"


def test_on_menu_recipe_is_locked_and_dish_undeletable(client: TestClient) -> None:
    flour = ingredient(client, "Flour", "kg", 1.0)
    soup = dish(client, "Soup", 10.0)
    line = client.post(
        "/dish-lines", json={"dishId": soup["id"], "ingredientId": flour["id"], "quantity": 1}
    ).json()
    client.post(f"/dishes/{soup['id']}/publish")
    assert client.delete(f"/dish-lines/{line['id']}").status_code == 409
    assert client.delete(f"/dishes/{soup['id']}").status_code == 409
    assert client.post(f"/dishes/{soup['id']}/rework").json()["status"] == "draft"


def test_ingredient_in_use_cannot_be_deleted(client: TestClient) -> None:
    flour = ingredient(client, "Flour")
    soup = dish(client)
    client.post("/dish-lines", json={"dishId": soup["id"], "ingredientId": flour["id"], "quantity": 1})
    assert client.delete(f"/ingredients/{flour['id']}").status_code == 409


def test_dish_filters(client: TestClient) -> None:
    dish(client, "Tomato Soup", 10.0)
    dish(client, "Bread", 3.0)
    assert len(client.get("/dishes", params={"q": "SOUP"}).json()) == 1
    assert len(client.get("/dishes", params={"price.gte": 5}).json()) == 1
    assert len(client.get("/dishes", params={"section": "main"}).json()) == 0
