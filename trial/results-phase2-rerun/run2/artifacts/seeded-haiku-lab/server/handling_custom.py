'''Hand-written rules for Handling: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with an error body; any other error answers 500. Either way
every write of the request is undone.
'''

import datetime

from sqlalchemy import select

from server.hooks import HookContext
from server.http import HttpError
from server.models.handling import CreateHandling
from server.tables.sample import samples


def _utc(text: str) -> datetime.datetime:
    '''A stored or sent RFC 3339 time with a zone, as an aware UTC datetime.'''
    return datetime.datetime.fromisoformat(text).astimezone(datetime.UTC)


def before_create(input: CreateHandling, ctx: HookContext) -> CreateHandling:
    '''
    Runs on POST /handlings after the body validated, before the insert. A log entry cannot be in the future, cannot
    come before its sample was collected, and cannot be added to an archived sample.
    '''
    handled_at = _utc(input.handled_at)
    if handled_at > datetime.datetime.now(datetime.UTC):
        raise HttpError(400, 'Handled at cannot be in the future')
    sample = ctx.db.execute(
        select(samples.c.collected_at, samples.c.archived_at).where(samples.c.id == input.sample_id)
    ).first()
    if sample is None:
        raise HttpError(400, 'Choose a sample that exists')
    if sample.archived_at is not None:
        raise HttpError(409, 'An archived sample takes no new log entries: restore it first')
    if handled_at < _utc(sample.collected_at):
        raise HttpError(409, 'A log entry cannot be from before the sample was collected')
    return input
