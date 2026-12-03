"""Hand-written rules for Shipment: the rules that reach the truck, which the spec cannot express.

The spec holds the rest: the statuses and their moves (loading needs at least one package), packages only while the
shipment is planned or loading, each package's volume and the shipment's counts and totals. Each effect runs in the
transition's transaction (ctx.db), so a raise undoes the move and whatever the effect wrote.
"""

import sqlalchemy as sa

from server.hooks import HookContext
from server.http import HttpError
from server.models.shipment import CreateShipment, Shipment
from server.tables.package import packages
from server.tables.truck import trucks


def _truck(truck_id: str, ctx: HookContext) -> sa.Row[tuple[object, ...]]:
    truck = ctx.db.execute(sa.select(trucks).where(trucks.c.id == truck_id)).first()
    if truck is None:
        raise HttpError(404, "Truck not found")
    return truck


def _set_truck(truck_id: str, status: str, ctx: HookContext) -> None:
    ctx.db.execute(sa.update(trucks).where(trucks.c.id == truck_id).values(status=status))


def before_create(input: CreateShipment, ctx: HookContext) -> CreateShipment:
    """A truck in maintenance takes no new shipment (409); the truck must exist, which the router has checked."""
    truck = ctx.db.execute(sa.select(trucks.c.status).where(trucks.c.id == input.truck_id)).first()
    if truck is not None and truck.status == "maintenance":
        raise HttpError(409, "the truck is in maintenance; plan the shipment on another truck")
    return input


def depart(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """
    depart (loading -> in-transit): the truck must be available (not on the road, not in maintenance), and the
    shipment's packages may weigh no more than the truck carries. Then the truck is on route.
    """
    _ = before, body
    truck = _truck(row.truck_id, ctx)
    if truck.status != "available":
        raise HttpError(409, f"the truck is {truck.status}; it cannot leave with this shipment")
    weight = ctx.db.execute(sa.select(sa.func.coalesce(sa.func.sum(packages.c.weight_kg), 0)).where(packages.c.shipment_id == row.id)).scalar_one()
    if float(weight) > float(truck.capacity_kg):
        raise HttpError(409, f"the packages weigh {weight} kg; the truck carries {truck.capacity_kg} kg at most")
    _set_truck(row.truck_id, "on-route", ctx)
    return row


def deliver(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """deliver (in-transit -> delivered): the truck is free again."""
    _ = before, body
    _set_truck(row.truck_id, "available", ctx)
    return row


def refuse(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """refuse (in-transit -> refused): the goods come back with the truck, which is free again."""
    _ = before, body
    _set_truck(row.truck_id, "available", ctx)
    return row
