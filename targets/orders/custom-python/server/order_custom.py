"""Hand-written rules for Order: the effects of its two transitions.

The spec holds the rest: the status and its moves (place: draft -> placed with at least one line; cancel: draft or
placed -> cancelled), the total only the server sets, and order lines only while the order is a draft. Each effect runs
in the transition's transaction (ctx.db), so a raise undoes the move and whatever the effect wrote. The Python
counterpart of targets/orders/custom/src/server/order.custom.ts.
"""

import sqlalchemy as sa

from server.hooks import HookContext
from server.http import HttpError
from server.models.order import Order
from server.models.product import Product
from server.tables.order import orders
from server.tables.order_line import order_lines
from server.tables.product import products


def _quantities(order_id: str, ctx: HookContext) -> dict[str, int]:
    """The order's quantity of each product (by product id), its lines for that product added together."""
    query = sa.select(order_lines.c.product_id, order_lines.c.quantity).where(order_lines.c.order_id == order_id)
    wanted: dict[str, int] = {}
    for line in ctx.db.execute(query).all():
        product_id = str(line.product_id)
        wanted[product_id] = wanted.get(product_id, 0) + int(line.quantity)
    return wanted


def place(row: Order, before: Order, body: object, ctx: HookContext) -> Order:
    """
    place: every product's stock is checked before anything is written, so a short product is a 409 that changes
    nothing (the move is undone with it). Then each product's stock goes down by the order's quantity of it, and the
    order's total becomes the sum at today's prices.
    """
    _ = before, body
    wanted = _quantities(row.id, ctx)
    query = sa.select(products).where(products.c.id.in_(list(wanted)))
    stocked = [Product.model_validate(p._mapping) for p in ctx.db.execute(query).all()]
    total = 0
    for p in stocked:
        quantity = wanted[p.id]
        if p.stock < quantity:
            raise HttpError(409, f"not enough {p.name}: {p.stock} in stock, the order wants {quantity}")
        total += quantity * p.price
    for p in stocked:
        ctx.db.execute(sa.update(products).where(products.c.id == p.id).values(stock=products.c.stock - wanted[p.id]))
    placed = ctx.db.execute(sa.update(orders).where(orders.c.id == row.id).values(total=total).returning(*orders.c)).first()
    if placed is None:
        raise HttpError(404, "Order not found")
    return Order.model_validate(placed._mapping)


def cancel(row: Order, before: Order, body: object, ctx: HookContext) -> Order:
    """cancel: a placed order gives each product back what it took; a draft one has nothing to give back."""
    _ = body
    if before.status == "placed":
        for product_id, quantity in _quantities(row.id, ctx).items():
            ctx.db.execute(sa.update(products).where(products.c.id == product_id).values(stock=products.c.stock + quantity))
    return row
