"""Hand-written rules for Order: the hooks the generated router calls and the handlers of its custom actions.

The orders target's rules (targets/orders/requests.md) that the spec cannot express: a status and a total only the
server sets, placing (stock taken from every product of the order, the total worked out) and cancelling (a placed
order's stock given back). Each runs in one transaction (ctx.db), so a raise undoes whatever it wrote. The Python
counterpart of targets/orders/custom/src/server/order.custom.ts.
"""

import sqlalchemy as sa

from server.hooks import HookContext
from server.http import HttpError
from server.models.order import CreateOrder, Order
from server.models.product import Product
from server.tables.order import orders
from server.tables.order_line import order_lines
from server.tables.product import products


def before_create(input: CreateOrder, ctx: HookContext) -> CreateOrder:
    """Runs on POST /orders before the insert. A client ``status`` or ``total`` is ignored: every new order is a draft at 0."""
    _ = ctx
    return input.model_copy(update={"status": "draft", "total": 0})


def _quantities(order_id: str, ctx: HookContext) -> dict[str, int]:
    """The order's quantity of each product (by product id), its lines for that product added together."""
    query = sa.select(order_lines.c.product_id, order_lines.c.quantity).where(order_lines.c.order_id == order_id)
    wanted: dict[str, int] = {}
    for line in ctx.db.execute(query).all():
        product_id = str(line.product_id)
        wanted[product_id] = wanted.get(product_id, 0) + int(line.quantity)
    return wanted


def _set(row: Order, ctx: HookContext, **values: object) -> Order:
    """Writes ``values`` to the order and answers the stored row."""
    stored = ctx.db.execute(sa.update(orders).where(orders.c.id == row.id).values(**values).returning(*orders.c)).first()
    if stored is None:
        raise HttpError(404, "Order not found")
    return Order.model_validate(stored._mapping)


def place(row: Order, body: object, ctx: HookContext) -> Order:
    """
    POST /orders/:id/place: only a draft order with at least one line (else 409). Every product's stock is checked
    before anything is written, so a short product is a 409 that changes nothing. Then each product's stock goes down
    by the order's quantity of it, and the order becomes placed with its total at today's prices.
    """
    _ = body
    if row.status != "draft":
        raise HttpError(409, f"the order is {row.status}; only a draft order can be placed")
    wanted = _quantities(row.id, ctx)
    if not wanted:
        raise HttpError(409, "the order has no line; add one before placing it")
    # Every line's product exists: the line's productId is a restrict ref.
    query = sa.select(products).where(products.c.id.in_(list(wanted)))
    stocked = [Product.model_validate(p._mapping) for p in ctx.db.execute(query).all()]
    total = 0
    for p in stocked:
        quantity = wanted[p.id]
        if p.stock < quantity:
            raise HttpError(409, f"not enough {p.name}: {p.stock} in stock, the order wants {quantity}")
        total += quantity * p.price
    for p in stocked:
        ctx.db.execute(sa.update(products).where(products.c.id == p.id).values(stock=p.stock - wanted[p.id]))
    return _set(row, ctx, status="placed", total=total)


def cancel(row: Order, body: object, ctx: HookContext) -> Order:
    """
    POST /orders/:id/cancel: a placed order gives each product back what it took, then it (or a draft order) becomes
    cancelled. Cancelling a cancelled order is 409.
    """
    _ = body
    if row.status == "cancelled":
        raise HttpError(409, "the order is already cancelled")
    if row.status == "placed":
        for product_id, quantity in _quantities(row.id, ctx).items():
            ctx.db.execute(sa.update(products).where(products.c.id == product_id).values(stock=products.c.stock + quantity))
    return _set(row, ctx, status="cancelled")
