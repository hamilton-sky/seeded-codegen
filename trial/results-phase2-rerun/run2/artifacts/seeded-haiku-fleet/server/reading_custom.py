'''Hand-written rules for Reading: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
'''

from datetime import UTC, datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy import Row

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.reading import CreateReading, Reading, UpdateReading
from server.tables.van import vans


def _van(ctx: HookContext, van_id: str) -> Row[Any]:
    '''The van a reading belongs to, with its fuel and tank. An unknown van is refused.'''
    van = ctx.db.execute(sa.select(vans.c.fuel, vans.c.tank_litres).where(vans.c.id == van_id)).first()
    if van is None:
        raise HttpError(400, 'Choose a van that exists')
    return van


def _check(ctx: HookContext, van_id: str, read_at: str, litres: float | None, cost: float | None) -> None:
    '''The rules a reading meets on its own and against its van.'''
    van = _van(ctx, van_id)
    if datetime.fromisoformat(read_at) > datetime.now(UTC):
        raise HttpError(400, "Read at can't be in the future")
    if cost is not None and abs(cost * 100 - round(cost * 100)) > 1e-6:
        raise HttpError(400, 'Cost (EUR) must be in whole cents, like 61.50')
    if litres is not None:
        if van.fuel == 'electric':
            raise HttpError(409, 'An electric van takes no fuel: leave litres out')
        if van.tank_litres is not None and litres > van.tank_litres:
            raise HttpError(409, f"Litres can't be more than the van's tank of {van.tank_litres} litres")


def before_create(input: CreateReading, ctx: HookContext) -> CreateReading:
    '''
    Runs on POST /readings after the body validated, before the insert. Return the input to insert, as is or changed
    (input.model_copy(update={...})). Raise HttpError(status, message) to refuse the request: nothing is written.
    ctx.db is the transaction this hook and the insert share.
    '''
    _check(ctx, input.van_id, input.read_at, input.litres, input.cost)
    return input


def before_update(row: Reading, change: Change[UpdateReading], ctx: HookContext) -> None:
    '''
    Runs on PATCH /readings/:id after the body validated, before anything is written, with the current row and the
    change (change.op is 'replace', 'update' or 'counter'). Raise HttpError(status, message) to refuse the request:
    nothing is written. ctx.db is the transaction this hook and the write share.
    '''
    if change.op == 'counter':
        return
    body = change.input
    replace = change.op == 'replace'
    sent = body.model_fields_set
    van_id = (body.van_id if replace or 'van_id' in sent else None) or row.van_id
    read_at = (body.read_at if replace or 'read_at' in sent else None) or row.read_at
    litres = body.litres if replace or 'litres' in sent else row.litres
    cost = body.cost if replace or 'cost' in sent else row.cost
    _check(ctx, van_id, read_at, litres, cost)
