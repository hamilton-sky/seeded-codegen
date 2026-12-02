"""Hand-written rules for OrderLine: the hooks the generated router calls.

The orders target's rule (targets/orders/requests.md) that the spec cannot express: an order's lines are added and
deleted only while the order is a draft. The Python counterpart of
targets/orders/custom/src/server/order-line.custom.ts.
"""

import sqlalchemy as sa

from server.hooks import HookContext
from server.http import HttpError
from server.models.order_line import CreateOrderLine, OrderLine
from server.tables.order import orders


def _order_status(order_id: str, ctx: HookContext) -> str | None:
    """The status of the order ``order_id`` names, or None when there is no such order."""
    order = ctx.db.execute(sa.select(orders.c.status).where(orders.c.id == order_id)).first()
    return None if order is None else str(order.status)


def before_create(input: CreateOrderLine, ctx: HookContext) -> CreateOrderLine:
    """Runs on POST /order-lines before the insert: the order must exist (else 400) and be a draft (else 409)."""
    status = _order_status(input.order_id, ctx)
    if status is None:
        raise HttpError(400, "orderId does not match an existing row in orders")
    if status != "draft":
        raise HttpError(409, f"the order is {status}; lines can be added only to a draft order")
    return input


def before_delete(row: OrderLine, ctx: HookContext) -> None:
    """Runs on DELETE /order-lines/:id before the delete: the line's order must be a draft (else 409)."""
    status = _order_status(row.order_id, ctx)
    if status != "draft":
        raise HttpError(409, f"the order is {status}; lines can be deleted only from a draft order")
