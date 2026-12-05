from typing import Any

from fastapi.testclient import TestClient


def make_ingredient(client: TestClient, name: str = "Beef", unit: str = "kg", cost: float = 10) -> dict[str, Any]:
    response = client.post("/ingredients", json={"name": name, "unit": unit, "costPerUnit": cost})
    assert response.status_code == 201, response.text
    return response.json()  # type: ignore[no-any-return]


def make_dish(client: TestClient, name: str = "Steak", price: float = 20) -> dict[str, Any]:
    response = client.post("/dishes", json={"name": name, "section": "main", "price": price})
    assert response.status_code == 201, response.text
    return response.json()  # type: ignore[no-any-return]


def add_line(client: TestClient, dish: str, ingredient: str, quantity: float) -> dict[str, Any]:
    response = client.post(
        "/dish-lines", json={"dishId": dish, "ingredientId": ingredient, "quantity": quantity}
    )
    assert response.status_code == 201, response.text
    return response.json()  # type: ignore[no-any-return]


def test_cost_margin_and_line_cost(client: TestClient) -> None:
    beef = make_ingredient(client)
    steak = make_dish(client)
    line = add_line(client, steak["id"], beef["id"], 0.125)
    assert line["lineCost"] == 1.25
    dish = client.get(f"/dishes/{steak['id']}").json()
    assert dish["cost"] == 1.25
    assert dish["margin"] == 93.75
    assert dish["lowMargin"] is False
    assert dish["lineCount"] == 1


def test_empty_recipe_costs_nothing(client: TestClient) -> None:
    dish = make_dish(client)
    assert dish["cost"] == 0
    assert dish["margin"] == 100
    assert dish["lineCount"] == 0


def test_ingredient_price_change_reaches_dish(client: TestClient) -> None:
    beef = make_ingredient(client, cost=10)
    steak = make_dish(client, price=20)
    add_line(client, steak["id"], beef["id"], 1)
    assert client.patch(f"/ingredients/{beef['id']}", json={"costPerUnit": 15}).status_code == 200
    dish = client.get(f"/dishes/{steak['id']}").json()
    assert dish["cost"] == 15
    assert dish["margin"] == 25
    assert dish["lowMargin"] is True


def test_publish_rules_and_on_menu_lock(client: TestClient) -> None:
    beef = make_ingredient(client, cost=10)
    steak = make_dish(client, price=20)
    refused = client.post(f"/dishes/{steak['id']}/publish")
    assert refused.status_code == 409
    assert "error" in refused.json()

    add_line(client, steak["id"], beef["id"], 1.5)  # cost 15, margin 25 -> below the floor
    assert client.post(f"/dishes/{steak['id']}/publish").status_code == 409

    client.patch(f"/ingredients/{beef['id']}", json={"costPerUnit": 5})  # cost 7.5, margin 62.5
    client.patch(f"/ingredients/{beef['id']}", json={"costPerUnit": 2})  # cost 3, margin 85
    published = client.post(f"/dishes/{steak['id']}/publish")
    assert published.status_code == 200
    assert published.json()["status"] == "on-menu"

    assert client.delete(f"/dishes/{steak['id']}").status_code == 409
    lines = client.get(f"/dishes/{steak['id']}/dish-lines").json()
    assert client.patch(f"/dish-lines/{lines[0]['id']}", json={"quantity": 2}).status_code == 409

    reworked = client.post(f"/dishes/{steak['id']}/rework")
    assert reworked.json()["status"] == "draft"
    assert client.delete(f"/dishes/{steak['id']}").status_code == 204


def test_ingredient_in_use_cannot_be_deleted(client: TestClient) -> None:
    beef = make_ingredient(client)
    steak = make_dish(client)
    add_line(client, steak["id"], beef["id"], 1)
    assert client.delete(f"/ingredients/{beef['id']}").status_code == 409


def test_duplicate_line_and_names(client: TestClient) -> None:
    beef = make_ingredient(client)
    steak = make_dish(client)
    add_line(client, steak["id"], beef["id"], 1)
    duplicate = client.post("/dish-lines", json={"dishId": steak["id"], "ingredientId": beef["id"], "quantity": 2})
    assert duplicate.status_code == 409
    assert client.post("/ingredients", json={"name": "BEEF", "unit": "kg", "costPerUnit": 1}).status_code == 409
    assert client.post("/dishes", json={"name": "steak", "section": "main", "price": 5}).status_code == 409


def test_bad_input_is_400_with_error(client: TestClient) -> None:
    beef = make_ingredient(client)
    steak = make_dish(client)
    too_precise = client.post("/dish-lines", json={"dishId": steak["id"], "ingredientId": beef["id"], "quantity": 0.1234})
    assert too_precise.status_code == 400
    assert "error" in too_precise.json()
    assert client.post("/dishes", json={"name": "X", "section": "main", "price": 1.005}).status_code == 400
    assert client.post("/dishes", json={"name": "X", "section": "soup", "price": 5}).status_code == 400
    assert client.post("/dish-lines", json={"dishId": "nope", "ingredientId": beef["id"], "quantity": 1}).status_code == 400


def test_unknown_ids_and_routes(client: TestClient) -> None:
    assert client.get("/dishes/nope").status_code == 404
    assert client.get("/dishes/nope/dish-lines").status_code == 404
    missing = client.get("/no-such-route")
    assert missing.status_code == 404
    assert "error" in missing.json()


def test_dish_filters(client: TestClient) -> None:
    beef = make_ingredient(client, cost=10)
    cheap = make_dish(client, name="Soup", price=20)
    add_line(client, cheap["id"], beef["id"], 1)  # margin 50, below the floor
    make_dish(client, name="Salad", price=30)  # no recipe, margin 100

    low = client.get("/dishes", params={"lowMargin": "true"}).json()
    assert [d["name"] for d in low] == ["Soup"]
    assert [d["name"] for d in client.get("/dishes", params={"q": "SAL"}).json()] == ["Salad"]
    priced = client.get("/dishes", params={"price.gte": 25}).json()
    assert [d["name"] for d in priced] == ["Salad"]
    margins = client.get("/dishes", params={"margin.lt": 65}).json()
    assert [d["name"] for d in margins] == ["Soup"]
    assert client.get("/dishes", params={"section": "pudding"}).status_code == 400


def test_root_redirects_to_ui(client: TestClient) -> None:
    response = client.get("/", follow_redirects=False)
    assert response.status_code in (302, 307)
    assert response.headers["location"] == "/ui/"
