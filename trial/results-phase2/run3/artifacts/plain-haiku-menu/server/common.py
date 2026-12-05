import uuid
from collections.abc import Iterable, Iterator, Sequence
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from server.errors import bad_request, conflict, not_found
from server.tables import DishLineRow, DishRow, IngredientRow


def get_session(request: Request) -> Iterator[Session]:
    session: Session = request.app.state.session_factory()
    try:
        yield session
    finally:
        session.close()


Db = Annotated[Session, Depends(get_session)]


def new_id() -> str:
    return str(uuid.uuid4())


def clean_name(raw: str) -> str:
    name = raw.strip()
    if not name or len(name) > 120:
        raise bad_request("name must be 1 to 120 characters")
    return name


def ensure_name_free(taken: Iterable[Sequence[str]], name: str, own_id: str | None, label: str) -> None:
    """Names are unique ignoring case. `taken` is (id, name) pairs."""
    for row_id, row_name in taken:
        if row_id != own_id and row_name.casefold() == name.casefold():
            raise conflict(f"a {label} named {name} already exists")


def need_dish(session: Session, dish_id: str) -> DishRow:
    dish = session.get(DishRow, dish_id)
    if dish is None:
        raise not_found("dish")
    return dish


def need_ingredient(session: Session, ingredient_id: str) -> IngredientRow:
    ingredient = session.get(IngredientRow, ingredient_id)
    if ingredient is None:
        raise not_found("ingredient")
    return ingredient


def need_line(session: Session, line_id: str) -> DishLineRow:
    line = session.get(DishLineRow, line_id)
    if line is None:
        raise not_found("dish line")
    return line


def ingredient_in_use(session: Session, ingredient_id: str) -> bool:
    return session.scalar(select(DishLineRow.id).where(DishLineRow.ingredient_id == ingredient_id).limit(1)) is not None


def recipe_is_locked(dish: DishRow) -> bool:
    return dish.status == "on-menu"


def recipe_locked_message() -> str:
    return "the recipe of a dish on the menu can't be changed; take the dish back to draft first"
