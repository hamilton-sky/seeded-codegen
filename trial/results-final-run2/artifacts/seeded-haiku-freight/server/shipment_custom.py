"""Hand-written rules for Shipment: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.
"""

from sqlalchemy import func, select, update

from server.hooks import HookContext
from server.http import HttpError
from server.models.shipment import Shipment
from server.tables.package import packages
from server.tables.truck import trucks


def _truck_state(ctx: HookContext, truck_id: str) -> tuple[str, float]:
    """The truck's status and its capacity in kilograms."""
    found = ctx.db.execute(
        select(trucks.c.status, trucks.c.capacity_kg).where(trucks.c.id == truck_id)
    ).one()
    return str(found.status), float(found.capacity_kg)


def _set_truck_status(ctx: HookContext, truck_id: str, status: str) -> None:
    """Writes the truck's status: the shipment rules, not a client, decide where a truck is."""
    ctx.db.execute(update(trucks).where(trucks.c.id == truck_id).values(status=status))


def _shipment_weight_kg(ctx: HookContext, shipment_id: str) -> float:
    """The total weight in kilograms of the packages of one shipment."""
    total = ctx.db.execute(
        select(func.sum(packages.c.weight_kg)).where(packages.c.shipment_id == shipment_id)
    ).scalar_one()
    return float(total or 0.0)


def depart(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """
    The effect of the transition POST /shipments/:id/depart (loading -> in-transit): runs after the row moved, in
    the same transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move
    means (other fields, other tables) and return the row to answer with. A raise (e.g. HttpError(409, ...)) undoes
    the move too.
    """
    status, capacity_kg = _truck_state(ctx, row.truck_id)
    if status != "available":
        raise HttpError(409, "the truck is not free: it must be available before a shipment can leave on it")
    weight_kg = _shipment_weight_kg(ctx, row.id)
    if weight_kg > capacity_kg:
        raise HttpError(
            409,
            f"the packages weigh {weight_kg:g} kg, more than the truck can carry ({capacity_kg:g} kg)",
        )
    _set_truck_status(ctx, row.truck_id, "on-route")
    return row


def deliver(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """
    The effect of the transition POST /shipments/:id/deliver (in-transit -> delivered): runs after the row moved, in
    the same transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move
    means (other fields, other tables) and return the row to answer with. A raise (e.g. HttpError(409, ...)) undoes
    the move too.
    """
    _set_truck_status(ctx, row.truck_id, "available")
    return row


def refuse(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """
    The effect of the transition POST /shipments/:id/refuse (in-transit -> refused): runs after the row moved, in
    the same transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move
    means (other fields, other tables) and return the row to answer with. A raise (e.g. HttpError(409, ...)) undoes
    the move too.
    """
    _set_truck_status(ctx, row.truck_id, "available")
    return row
