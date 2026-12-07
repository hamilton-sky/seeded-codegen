'''Hand-written rules for Sample: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with a JSON error body; any other error answers 500. Either way
every write of the request is undone.

hookSets: archivedAt. The generated tests assert these fields for presence and type only.
'''

from datetime import UTC, datetime

from sqlalchemy import func, select, update

from server.hooks import Change, HookContext, InputChange
from server.http import HttpError
from server.models.sample import CreateSample, Sample, UpdateSample
from server.tables.handling import handlings
from server.tables.sample import samples


def _parse(value: str) -> datetime:
    return datetime.fromisoformat(value)


def _now_text() -> str:
    now = datetime.now(UTC)
    return now.strftime('%Y-%m-%dT%H:%M:%S.') + f'{now.microsecond // 1000:03d}Z'


def _reload(ctx: HookContext, sample_id: str) -> Sample:
    row = ctx.db.execute(select(samples).where(samples.c.id == sample_id)).one()
    return Sample.model_validate(row._mapping)


def _check_not_archived(row: Sample) -> None:
    if row.archived_at is not None:
        raise HttpError(409, 'This sample is archived; restore it before changing or moving it')


def before_create(input: CreateSample, ctx: HookContext) -> CreateSample:
    '''
    Runs on POST /samples after the body validated, before the insert. Return the input to insert, as is or changed
    (input.model_copy(update={...})). Raise HttpError(status, message) to refuse the request: nothing is written.
    ctx.db is the transaction this hook and the insert share.
    '''
    if _parse(input.collected_at) > datetime.now(UTC):
        raise HttpError(400, 'Collected at cannot be in the future')
    return input


def before_update(row: Sample, change: Change[UpdateSample], ctx: HookContext) -> None:
    '''
    Runs on PATCH /samples/:id after the body validated, before anything is written, with the current row and the
    change. Raise HttpError(status, message) to refuse the request: nothing is written.
    '''
    _check_not_archived(row)
    if row.status == 'disposed':
        raise HttpError(409, 'A disposed sample cannot be changed')
    if isinstance(change, InputChange) and change.input.collected_at is not None:
        new_collected = change.input.collected_at
        if _parse(new_collected) > datetime.now(UTC):
            raise HttpError(400, 'Collected at cannot be in the future')
        earliest = ctx.db.execute(
            select(func.min(handlings.c.handled_at)).where(handlings.c.sample_id == row.id)
        ).scalar()
        if earliest is not None and _parse(earliest) < _parse(new_collected):
            raise HttpError(409, 'The sample has log entries from before this collection time')


def archive(row: Sample, body: object, ctx: HookContext) -> Sample:
    if row.archived_at is not None:
        raise HttpError(409, 'This sample is already archived')
    if row.status not in ('reported', 'disposed'):
        raise HttpError(409, 'Only a reported or disposed sample can be archived')
    ctx.db.execute(update(samples).where(samples.c.id == row.id).values(archived_at=_now_text()))
    return _reload(ctx, row.id)


def restore(row: Sample, body: object, ctx: HookContext) -> Sample:
    if row.archived_at is None:
        raise HttpError(409, 'This sample is not archived')
    ctx.db.execute(update(samples).where(samples.c.id == row.id).values(archived_at=None))
    return _reload(ctx, row.id)


def _moved(row: Sample, before: Sample) -> Sample:
    _check_not_archived(before)
    return row


def start(row: Sample, before: Sample, body: object, ctx: HookContext) -> Sample:
    return _moved(row, before)


def report(row: Sample, before: Sample, body: object, ctx: HookContext) -> Sample:
    return _moved(row, before)


def dispose(row: Sample, before: Sample, body: object, ctx: HookContext) -> Sample:
    return _moved(row, before)
