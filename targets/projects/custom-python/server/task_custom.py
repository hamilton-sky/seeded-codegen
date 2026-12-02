"""Hand-written rules for Task: the hooks the generated router calls.

The projects target's rules (targets/projects/requests.md) that the spec cannot express: a status only the server
sets on create, no task on a closed project, and the allowed moves between the statuses. That a status is one of
todo, doing and done is the spec's (``values``): the body is checked before any hook. The Python counterpart of
targets/projects/custom/src/server/task.custom.ts.
"""

import sqlalchemy as sa

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.task import CreateTask, Task, UpdateTask
from server.tables.project import projects

#: The moves a task's status may make; sending the status it already has is always accepted.
MOVES: dict[str, tuple[str, ...]] = {"todo": ("doing",), "doing": ("done", "todo"), "done": ()}


def _open_project(project_id: str, ctx: HookContext) -> None:
    """The project ``project_id`` names must exist (else 400) and be open (else 409): a closed project takes no task."""
    project = ctx.db.execute(sa.select(projects.c.status).where(projects.c.id == project_id)).first()
    if project is None:
        raise HttpError(400, "projectId does not match an existing row in projects")
    if project.status == "closed":
        raise HttpError(409, "the project is closed; reopen it to add tasks")


def before_create(input: CreateTask, ctx: HookContext) -> CreateTask:
    """Runs on POST /tasks before the insert: the project must be open. A client ``status`` is ignored: every task starts todo."""
    _open_project(input.project_id, ctx)
    return input.model_copy(update={"status": "todo"})


def before_update(row: Task, change: Change[UpdateTask], ctx: HookContext) -> None:
    """
    Runs on PATCH /tasks/:id before anything is written. A status other than the current one must be an allowed move
    (else 409, and nothing changes, the title included). A task moved to another project must land in an open one.
    """
    if change.op == "counter":
        return
    status = change.input.status
    project_id = change.input.project_id
    if status is not None and status != row.status and status not in MOVES.get(row.status, ()):
        raise HttpError(409, f"a task cannot move from {row.status} to {status}")
    if project_id is not None and project_id != row.project_id:
        _open_project(project_id, ctx)
