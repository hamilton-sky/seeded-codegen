'''Hand-written rules for Handling: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with a JSON error body; any other error answers 500. Either way
every write of the request is undone.
'''

from datetime import UTC, datetime

from sqlalchemy import select

from server.hooks import HookContext
from server.http import HttpError
from server.models.handling import CreateHandling
from server.tables.sample import samples


def _parse(value: str) -> datetime:
    return datetime.fromisoformat(value)


def before_create(input: CreateHandling, ctx: HookContext) -> CreateHandling:
    '''
    Runs on POST /handlings after the body validated, before the insert. A log entry is only written for a sample
    that exists and is neither archived nor disposed, at a time that is not in the future and not before collection.
    '''
    sample = ctx.db.execute(select(samples).where(samples.c.id == input.sample_id)).first()
    if sample is None:
        raise HttpError(400, 'Sample does not exist')
    if sample.archived_at is not None:
        raise HttpError(409, 'This sample is archived; restore it before logging entries')
    if sample.status == 'disposed':
        raise HttpError(409, 'A disposed sample takes no new log entries')
    handled = _parse(input.handled_at)
    if handled > datetime.now(UTC):
        raise HttpError(400, 'Handled at cannot be in the future')
    if handled < _parse(sample.collected_at):
        raise HttpError(409, 'Handled at cannot be before the sample was collected')
    return input
