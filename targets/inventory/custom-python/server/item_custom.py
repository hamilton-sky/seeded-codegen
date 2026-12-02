"""Hand-written rules for Item: the hooks the generated router calls and the handlers of its custom actions.

The inventory target's archiving requirement (targets/inventory/requests.md), which the spec cannot express: an item
can be archived, and an archived item's stock cannot be adjusted. The Python counterpart of
targets/inventory/custom/src/server/item.custom.ts.
"""

import sqlalchemy as sa

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.item import CreateItem, Item, UpdateItem
from server.tables.item import items


def before_create(input: CreateItem, ctx: HookContext) -> CreateItem:
    """
    Runs on POST /items before the insert. ``archived`` is only ever set by the archive action, so a client value on
    create is ignored: every new item starts not archived.
    """
    _ = ctx
    return input.model_copy(update={"archived": False})


def before_update(row: Item, change: Change[UpdateItem], ctx: HookContext) -> None:
    """
    Runs on PATCH /items/:id, POST /items/:id/adjust before anything is written. Refuses a stock adjustment of an
    archived item as a conflict; nothing else is refused.
    """
    _ = ctx
    if change.op == "counter" and row.archived:
        raise HttpError(409, "the item is archived; its stock cannot be adjusted")


def archive(row: Item, body: object, ctx: HookContext) -> Item:
    """POST /items/:id/archive: marks the item archived and answers the stored row."""
    _ = body
    updated = ctx.db.execute(sa.update(items).where(items.c.id == row.id).values(archived=True).returning(*items.c)).first()
    if updated is None:
        raise HttpError(404, "Item not found")
    return Item.model_validate(updated._mapping)
