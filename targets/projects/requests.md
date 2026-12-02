# Projects: requests

I need a small task tracker, with projects (at `/projects`) and their tasks (at `/tasks`). A task moves from to do,
to doing, to done, and a project can only be closed once all its tasks are done.

- A project has a `name`, which is required, and a `status`: `open` or `closed`. I don't set the `status` myself:
  every new project starts `open`, and if I send a `status` when I make one, it is ignored.
- I can add a project, list all projects (`GET /projects`), look one up (`GET /projects/<id>`) and delete one
  (`DELETE /projects/<id>`). A project that has any task can't be deleted: that is refused as a conflict (409).
- A task belongs to one project (`projectId`, the project's id) and has a `title`. Both are required. The project
  must exist; if it doesn't, it is bad input (400).
- A task has a `status`: `todo`, `doing` or `done`. Every new task starts `todo`; if I send a `status` when I make
  one, it is ignored. A `status` that is not one of those three is bad input (400), when I make a task and when I
  change one.
- Adding a task to a `closed` project is refused as a conflict (409), and nothing is stored.
- I can list all tasks (`GET /tasks`), look one up (`GET /tasks/<id>`) and list one project's tasks
  (`GET /projects/<id>/tasks`). Asking for the tasks of a project that doesn't exist says "not found" (404).
- I can change a task's `title` and/or its `status` with `PATCH /tasks/<id>`, and delete a task with
  `DELETE /tasks/<id>`.
- A task's `status` moves only these ways: `todo` to `doing`, `doing` to `done`, and `doing` back to `todo`. Any
  other change (for example `todo` straight to `done`, or anything away from `done`) is refused as a conflict
  (409), and the task stays exactly as it was, its `title` too. Sending the `status` it already has is fine.
- I close a project with `POST /projects/<id>/close` and get the project back with its `status` `closed`. While any
  of its tasks is not `done`, closing it is refused as a conflict (409) and it stays `open`. Closing a project that
  is already `closed` is refused as a conflict (409). A project with no task can be closed.
- I reopen a `closed` project with `POST /projects/<id>/reopen` and get it back `open`; then tasks can be added to
  it again. Reopening a project that is already `open` is refused as a conflict (409).

General rules:

- Requests and answers are JSON. When something goes wrong I get a JSON answer with an error message under
  `error`.
- The server picks every `id`. Adding a project or a task answers 201 with what was added. Listing, looking up,
  changing, closing and reopening answer 200.
- A delete that succeeds answers 204 with no body.
- Asking for something that doesn't exist says "not found" (404). Bad input says "bad request" (400). A conflict
  answers 409.
