"""Hand-written hooks and actions for Book, used by the python-backend acceptance tests.

Written against spec.md § Interfaces, Custom file API. Titles steer what each hook does.
"""

import time

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.book import Book, CreateBook, ReplaceBook, UpdateBook
from server.tables.book import books


def before_create(input: CreateBook, ctx: HookContext) -> CreateBook:
    """Refuse, serialise a check-then-write, or mark the title, by its prefix."""
    if input.title == "refuse-create":
        raise HttpError(422, "refused by before_create")
    if input.title.startswith("solo-"):
        query = books.select().where(books.c.title == input.title)
        if ctx.db.execute(query).first() is not None:
            raise HttpError(409, "that title is taken")
        time.sleep(0.5)
    if input.title.startswith("mark-"):
        return input.model_copy(update={"title": input.title + " (checked)"})
    return input


def after_create(row: Book, ctx: HookContext) -> None:
    """Refuse or fail after the insert, by the title."""
    _ = ctx
    if row.title == "undo-after-create":
        raise HttpError(409, "refused by after_create")
    if row.title == "crash-after-create":
        raise RuntimeError("acceptance-marker-after-create-crash")


def before_update(
    row: Book, change: Change[ReplaceBook | UpdateBook], ctx: HookContext
) -> None:
    """Refuse every change to a locked row: PUT, PATCH and the counter alike."""
    _ = (change, ctx)
    if row.title == "locked":
        raise HttpError(409, "the row is locked")


def after_update(row: Book, before: Book, ctx: HookContext) -> None:
    """Refuse after the write, which must undo it."""
    _ = (before, ctx)
    if row.title == "undo-after-update":
        raise HttpError(409, "refused by after_update")


def before_delete(row: Book, ctx: HookContext) -> None:
    """Refuse to delete a row titled keep-me."""
    _ = ctx
    if row.title == "keep-me":
        raise HttpError(409, "refused by before_delete")


def _retitle(row: Book, title: str, ctx: HookContext) -> Book:
    """Write a new title through the request's own connection and read the row back."""
    ctx.db.execute(books.update().where(books.c.id == row.id).values(title=title))
    found = ctx.db.execute(books.select().where(books.c.id == row.id)).one()
    return Book.model_validate(found._mapping)


def stamp(row: Book, body: object, ctx: HookContext) -> Book:
    """Append " stamped" to the title and answer the row."""
    _ = body
    return _retitle(row, row.title + " stamped", ctx)


def explode(row: Book, body: object, ctx: HookContext) -> Book:
    """Write, then refuse: the write must be undone."""
    _ = body
    _retitle(row, "exploded", ctx)
    raise HttpError(409, "explode refused after writing")


def crash(row: Book, body: object, ctx: HookContext) -> Book:
    """Write, then fail with something that is not an HttpError."""
    _ = body
    _retitle(row, "crashed", ctx)
    raise RuntimeError("acceptance-marker-action-crash")


def pass_(row: Book, body: object, ctx: HookContext) -> Book:
    """The action named "pass": a Python keyword, so its function takes a trailing _."""
    _ = body
    return _retitle(row, row.title + " passed", ctx)
