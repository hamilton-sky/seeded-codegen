"""Hand-written rules for Application: the rules that cross rows, which the spec cannot express.

The spec holds the rest: the stages and their moves (an offer needs two passing interviews), who may move an
application, applying only to an open opening, interviews only until an offer, and the counts. The Python counterpart
of targets/hiring/custom/src/server/application.custom.ts.
"""

import sqlalchemy as sa

from server.hooks import HookContext
from server.http import HttpError
from server.models.application import Application, CreateApplication
from server.tables.application import applications
from server.tables.opening import openings


def before_create(input: CreateApplication, ctx: HookContext) -> CreateApplication:
    """One live application per candidate per opening: another is a 409 until the earlier one is rejected or withdrawn."""
    live = ctx.db.execute(
        sa.select(applications.c["id"])
        .where(
            applications.c["candidate_id"] == input.candidate_id,
            applications.c["opening_id"] == input.opening_id,
            applications.c["stage"].not_in(["rejected", "withdrawn"]),
        )
        .limit(1)
    ).first()
    if live is not None:
        raise HttpError(409, "this candidate already has a live application for this opening")
    return input


def hire(row: Application, before: Application, body: object, ctx: HookContext) -> Application:
    """
    hire (offer -> hired): only into an opening that is still open (409 otherwise, and the move is undone). Once the
    opening has as many hires as its headcount, it is filled.
    """
    _ = (before, body)
    opening = ctx.db.execute(sa.select(openings).where(openings.c["id"] == row.opening_id)).first()
    if opening is None:
        raise HttpError(404, "Opening not found")
    status = opening._mapping["status"]
    if status != "open":
        raise HttpError(409, f"the opening is {status}; hire only into an open opening")
    hired = ctx.db.execute(
        sa.select(sa.func.count()).select_from(applications).where(applications.c["opening_id"] == opening._mapping["id"], applications.c["stage"] == "hired")
    ).scalar_one()
    if hired >= opening._mapping["headcount"]:
        ctx.db.execute(sa.update(openings).where(openings.c["id"] == opening._mapping["id"]).values(status="filled"))
    return row
