"""Hand-written rules for Shipment: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.
"""

from sqlalchemy import func, select, update

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.shipment import Shipment, UpdateShipment
from server.tables.package import packages
from server.tables.truck import trucks

EDITABLE = ("planned", "loading")


def _set_truck_status(row: Shipment, status: str, ctx: HookContext) -> None:
    ctx.db.execute(update(trucks).where(trucks.c.id == row.truck_id).values(status=status))


def before_update(row: Shipment, change: Change[UpdateShipment], ctx: HookContext) -> None:
    """
    Runs on PATCH /shipments/:id after the body validated, before anything is written, with the current row and the
    change (change.op is "replace", "update" or "counter"). Raise HttpError(status, message) to refuse the request:
    nothing is written. ctx.db is the transaction this hook and the write share.
    """
    if row.status not in EDITABLE:
        raise HttpError(409, f"a shipment that is {row.status} can't be changed")


def before_delete(row: Shipment, ctx: HookContext) -> None:
    """
    Runs on DELETE /shipments/:id with the current row, before the delete. Raise HttpError(status, message) to
    refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
    """
    if row.status == "in-transit":
        raise HttpError(409, "a shipment on the road can't be deleted")


def depart(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """
    The effect of the transition POST /shipments/:id/depart (loading -> in-transit): runs after the row moved, in
    the same transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move
    means (other fields, other tables) and return the row to answer with. A raise (e.g. HttpError(409, ...)) undoes
    the move too.
    """
    truck = ctx.db.execute(
        select(trucks.c.status, trucks.c.capacity_kg).where(trucks.c.id == row.truck_id)
    ).one_or_none()
    if truck is None:
        raise HttpError(409, "the shipment's truck does not exist")
    if truck.status != "available":
        raise HttpError(409, "the truck is not free")
    total = float(
        ctx.db.execute(
            select(func.coalesce(func.sum(packages.c.weight_kg), 0.0)).where(packages.c.shipment_id == row.id)
        ).scalar_one()
    )
    capacity = float(truck.capacity_kg)
    if total > capacity:
        raise HttpError(409, f"the packages weigh {total} kg, more than the truck can carry ({capacity} kg)")
    _set_truck_status(row, "on-route", ctx)
    return row


def deliver(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """
    The effect of the transition POST /shipments/:id/deliver (in-transit -> delivered): runs after the row moved, in
    the same transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move
    means (other fields, other tables) and return the row to answer with. A raise (e.g. HttpError(409, ...)) undoes
    the move too.
    """
    _set_truck_status(row, "available", ctx)
    return row


def refuse(row: Shipment, before: Shipment, body: object, ctx: HookContext) -> Shipment:
    """
    The effect of the transition POST /shipments/:id/refuse (in-transit -> refused): runs after the row moved, in
    the same transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move
    means (other fields, other tables) and return the row to answer with. A raise (e.g. HttpError(409, ...)) undoes
    the move too.
    """
    _set_truck_status(row, "available", ctx)
    return row
