'''Hand-written rules for Sample: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with an error body; any other error answers 500. Either way
every write of the request is undone.
'''

import datetime

from sqlalchemy import func, select

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.sample import CreateSample, Sample, UpdateSample
from server.tables.handling import handlings


def _utc(text: str) -> datetime.datetime:
    '''A stored or sent RFC 3339 time with a zone, as an aware UTC datetime.'''
    return datetime.datetime.fromisoformat(text).astimezone(datetime.UTC)


def _check_collected_at(collected_at: str) -> None:
    '''A sample cannot have been collected in the future.'''
    if _utc(collected_at) > datetime.datetime.now(datetime.UTC):
        raise HttpError(400, 'Collected at cannot be in the future')


def before_create(input: CreateSample, ctx: HookContext) -> CreateSample:
    '''
    Runs on POST /samples after the body validated, before the insert. Returns the input to insert.
    Raises HttpError to refuse the request: nothing is written.
    '''
    _check_collected_at(input.collected_at)
    return input


def before_update(row: Sample, change: Change[UpdateSample], ctx: HookContext) -> None:
    '''
    Runs on PATCH /samples/:id before anything is written. An archived sample is read-only, and a new collection
    time may not be in the future or come after a handling already logged for the sample.
    '''
    if change.op not in ('update', 'replace'):
        return
    if row.archived_at is not None:
        raise HttpError(409, 'An archived sample cannot be changed: restore it first')
    body = change.input
    if 'collected_at' in body.model_fields_set and body.collected_at is not None:
        _check_collected_at(body.collected_at)
        earliest = ctx.db.execute(
            select(func.min(handlings.c.handled_at)).where(handlings.c.sample_id == row.id)
        ).scalar()
        if earliest is not None and _utc(earliest) < _utc(body.collected_at):
            raise HttpError(409, 'A handling of this sample is logged before its new collection time')
