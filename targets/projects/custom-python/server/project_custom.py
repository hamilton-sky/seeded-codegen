"""Hand-written rules for Project: the hooks the generated router calls and the handlers of its custom actions.

The projects target's rules (targets/projects/requests.md) that the spec cannot express: a status only the server
sets, closing (only once every task of the project is done) and reopening. Each runs in one transaction (ctx.db).
The Python counterpart of targets/projects/custom/src/server/project.custom.ts.
"""

import sqlalchemy as sa

from server.hooks import HookContext
from server.http import HttpError
from server.models.project import CreateProject, Project
from server.tables.project import projects
from server.tables.task import tasks


def before_create(input: CreateProject, ctx: HookContext) -> CreateProject:
    """Runs on POST /projects before the insert. A client ``status`` is ignored: every new project is open."""
    _ = ctx
    return input.model_copy(update={"status": "open"})


def _set_status(row: Project, status: str, ctx: HookContext) -> Project:
    """Sets the project's status and answers the stored row."""
    updated = ctx.db.execute(
        sa.update(projects).where(projects.c.id == row.id).values(status=status).returning(*projects.c)
    ).first()
    if updated is None:
        raise HttpError(404, "Project not found")
    return Project.model_validate(updated._mapping)


def close(row: Project, body: object, ctx: HookContext) -> Project:
    """
    POST /projects/:id/close: a closed project is 409, and so is one with any task that is not done (read through
    ctx.db, in the action's transaction). Otherwise the project becomes closed; one with no task closes too.
    """
    _ = body
    if row.status == "closed":
        raise HttpError(409, "the project is already closed")
    query = sa.select(tasks.c.id, tasks.c.status).where(tasks.c.project_id == row.id, tasks.c.status != "done").limit(1)
    task = ctx.db.execute(query).first()
    if task is not None:
        raise HttpError(409, f"the project has a task that is {task.status}; every task must be done before it closes")
    return _set_status(row, "closed", ctx)


def reopen(row: Project, body: object, ctx: HookContext) -> Project:
    """POST /projects/:id/reopen: a closed project becomes open; an open one is 409."""
    _ = body
    if row.status != "closed":
        raise HttpError(409, f"the project is {row.status}; only a closed project can be reopened")
    return _set_status(row, "open", ctx)
