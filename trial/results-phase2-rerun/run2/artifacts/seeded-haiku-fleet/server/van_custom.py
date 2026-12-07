'''Hand-written rules for Van: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
'''

import re

import sqlalchemy as sa

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.van import CreateVan, UpdateVan, Van
from server.tables.reading import readings

PLATE = re.compile(r'[A-Z0-9-]{2,10}')


def _shape(plate: str, fuel: str, tank: int | None) -> None:
    '''A plate of capitals, digits and dashes; a tank for every van but an electric one.'''
    if PLATE.fullmatch(plate) is None:
        raise HttpError(400, 'Plate must be capital letters, digits and dashes, like AB-123-CD')
    if fuel == 'electric' and tank is not None:
        raise HttpError(400, 'An electric van has no tank: leave tankLitres out')
    if fuel != 'electric' and tank is None:
        raise HttpError(400, 'A diesel or petrol van needs its tank in litres')


def _fits_readings(ctx: HookContext, van_id: str, fuel: str, tank: int | None) -> None:
    '''The van's existing readings must still fit it: no fuel for an electric van, no more litres than the tank.'''
    fuelled = ctx.db.execute(
        sa.select(sa.func.count())
        .select_from(readings)
        .where(readings.c.van_id == van_id, readings.c.litres.is_not(None))
    ).scalar_one()
    if fuel == 'electric' and fuelled:
        raise HttpError(409, "A van with fuel readings can't be electric")
    if tank is not None:
        most = ctx.db.execute(
            sa.select(sa.func.max(readings.c.litres)).where(readings.c.van_id == van_id)
        ).scalar()
        if most is not None and most > tank:
            raise HttpError(409, f'A reading has more litres than a {tank}-litre tank')


def before_create(input: CreateVan, ctx: HookContext) -> CreateVan:
    '''
    Runs on POST /vans after the body validated, before the insert. Return the input to insert, as is or changed
    (input.model_copy(update={...})). Raise HttpError(status, message) to refuse the request: nothing is written.
    ctx.db is the transaction this hook and the insert share.
    '''
    _shape(input.plate, input.fuel, input.tank_litres)
    return input


def before_update(row: Van, change: Change[UpdateVan], ctx: HookContext) -> None:
    '''
    Runs on PATCH /vans/:id after the body validated, before anything is written, with the current row and the
    change (change.op is 'replace', 'update' or 'counter'). Raise HttpError(status, message) to refuse the request:
    nothing is written. ctx.db is the transaction this hook and the write share.
    '''
    if change.op == 'counter':
        return
    body = change.input
    replace = change.op == 'replace'
    sent = body.model_fields_set
    plate = (body.plate if replace or 'plate' in sent else None) or row.plate
    fuel = (body.fuel if replace or 'fuel' in sent else None) or row.fuel
    tank = body.tank_litres if replace or 'tank_litres' in sent else row.tank_litres
    _shape(plate, fuel, tank)
    _fits_readings(ctx, row.id, fuel, tank)
