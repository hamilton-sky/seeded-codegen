"""Hand-written rules for Shipment: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.
"""

import sqlalchemy as sa

from server.hooks import Change, CounterChange, HookContext
from server.http import HttpError
from server.models.shipment import Shipment, UpdateShipment
from server.tables.package import packages
from server.tables.truck import trucks


def _truck(ctx: HookContext, truck_id: str) -> tuple[str, float] | None:
    """The truck's status and capacity, or None when there is no such truck."""
    found = ctx.db.execute(
        sa.select(trucks.c.status, trucks.c.capacity_kg).where(trucks.c.id == truck_id)
    ).one_or_none()
    if found is None:
        return None
    return str(found[0]), float(found[1])


def _set_truck_status(ctx: HookContext, truck_id: str, status: str) -> None:
    ctx.db.execute(sa.update(trucks).where(trucks.c.id == truck_id).values(status=status))


def before_update(row: Shipment, change: Change[UpdateShipment], ctx: HookContext) -> None:
    """
    Runs on PATCH /shipments/:id after the body validated, before anything is written, with the current row and the
    change (change.op is "replace", "update" or "counter"). Raise HttpError(status, message) to refuse the request:
    nothing is written. ctx.db is the transaction this hook and the write share.
    """
    if isinstance(change, CounterChange):
        return
    new_truck = change.input.truck_id
    if new_truck is None or new_truck == row.truck_id:
        return
    truck = _truck(ctx, new_truck)
    if truck is None:
        raise HttpError(400, "truckId must name an existing truck")
    if row.status not in ("planned", "loading"):
        raise HttpError(409, "a shipment can be moved to another truck only before it leaves")
    if truck[0] == "maintenance":
        raise HttpError(409, "a truck in the workshop can't be given new shipments")


def depart(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """
    The effect of the transition POST /shipments/:id/depart (loading -> in-transit): the truck must be free and able
    to carry the packages' total weight; the truck is then on the road.
    """
    truck = _truck(ctx, row.truck_id)
    if truck is None:
        raise HttpError(409, "the shipment's truck no longer exists")
    status, capacity = truck
    if status != "available":
        raise HttpError(409, "the truck must be free for the shipment to leave")
    total = ctx.db.execute(
        sa.select(sa.func.coalesce(sa.func.sum(packages.c.weight_kg), 0)).where(packages.c.shipment_id == row.id)
    ).scalar_one()
    if float(total) > capacity:
        raise HttpError(409, "the packages weigh more than the truck can carry")
    _set_truck_status(ctx, row.truck_id, "on-route")
    return row


def deliver(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """
    The effect of the transition POST /shipments/:id/deliver (in-transit -> delivered): the truck is free again.
    """
    _set_truck_status(ctx, row.truck_id, "available")
    return row


def refuse(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """
    The effect of the transition POST /shipments/:id/refuse (in-transit -> refused): the truck is free again.
    """
    _set_truck_status(ctx, row.truck_id, "available")
    return row
