"""Hand-written rules for Shipment: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.
"""

import sqlalchemy as sa

from server.hooks import Change, HookContext, InputChange
from server.http import HttpError
from server.models.shipment import Shipment, UpdateShipment
from server.tables.package import packages
from server.tables.truck import trucks


def _truck_status(ctx: HookContext, truck_id: str) -> str | None:
    """The truck's status, or None when there is no such truck."""
    value = ctx.db.execute(sa.select(trucks.c.status).where(trucks.c.id == truck_id)).scalar_one_or_none()
    return None if value is None else str(value)


def _set_truck_status(ctx: HookContext, truck_id: str, status: str) -> None:
    ctx.db.execute(sa.update(trucks).where(trucks.c.id == truck_id).values(status=status))


def before_update(row: Shipment, change: Change[UpdateShipment], ctx: HookContext) -> None:
    """
    Moving a shipment to another truck: only while it is planned or loading, and never onto a truck in the workshop.
    """
    if not isinstance(change, InputChange):
        return
    new_truck = change.input.truck_id
    if new_truck is None or new_truck == row.truck_id:
        return
    if row.status not in ("planned", "loading"):
        raise HttpError(409, f"a shipment that is {row.status} cannot be moved to another truck")
    status = _truck_status(ctx, new_truck)
    if status is None:
        # An unknown truck: the router's reference check answers it.
        return
    if status == "maintenance":
        raise HttpError(409, "a truck in the workshop cannot be given new shipments")


def depart(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """
    loading -> in-transit: the truck must be free and able to carry the packages' total weight; it is then on the road.
    """
    truck = ctx.db.execute(
        sa.select(trucks.c.status, trucks.c.capacity_kg).where(trucks.c.id == row.truck_id)
    ).first()
    if truck is None:
        raise HttpError(409, "the shipment's truck no longer exists")
    status = str(truck.status)
    capacity = float(truck.capacity_kg)
    if status != "available":
        raise HttpError(409, f"the truck must be available to depart, but it is {status}")
    total = ctx.db.execute(
        sa.select(sa.func.coalesce(sa.func.sum(packages.c.weight_kg), 0)).where(packages.c.shipment_id == row.id)
    ).scalar_one()
    total_weight = float(total)
    if total_weight > capacity:
        raise HttpError(
            409,
            f"the packages weigh {total_weight:g} kg, more than the truck can carry ({capacity:g} kg)",
        )
    _set_truck_status(ctx, row.truck_id, "on-route")
    return row


def deliver(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """in-transit -> delivered: the truck is free again."""
    _set_truck_status(ctx, row.truck_id, "available")
    return row


def refuse(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """in-transit -> refused: the shipment is brought back and the truck is free again."""
    _set_truck_status(ctx, row.truck_id, "available")
    return row
