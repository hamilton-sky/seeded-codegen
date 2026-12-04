# Project tracking for several teams: requests

Several companies use one project tracker. Each company has its own workspace and must never see another company's
projects or tasks, not in a list, not by a filter, not by guessing an address, and a task can only be put on a
project of the same company. People sign up with their email and a password. Signing up gives a person a workspace of
their own, where they are the admin. A person can be in several workspaces, with a role in each, and switches between
them from the top of every page. A workspace's admin adds a colleague who already has an account, by their email;
the colleague is a member.

A project has a unique name (unique within the company: two companies may both have an "Alpha") and an optional
budget; it shows how many tasks it has. Only a workspace admin deletes a project. A task has a title, belongs to a
project, and moves from todo to doing (start) and from doing to done (finish).

Every change to a project or task is kept in a history: who did it, when, and what the fields were before and after.
The history of a record is shown on its page. Only an admin reads the history, nobody can change or erase it, and a
change that fails leaves no trace in it.

## What the app answers

The app is also called directly, not only through its pages.

- A project is at `/projects` with a `name`, an optional `budget` and a read-only `taskCount`. A task is at `/tasks`
  with a `title`, a `status` and the `projectId` it is on. Every row has an `id`. A failure has an `error` that says
  why in a sentence.
- Success is 200, or 201 when something is made and 204 when something is removed. 400 is something wrong in what was
  sent, 401 is "sign in first", 403 is "you may not do this", and 409 is a project name already used in the same company, and 404 is a row you may not see (another company's):
  it is as if it did not exist.
- People sign up, sign in and out at `/api/auth`. Workspaces are at `/api/workspaces` (mine; create; switch with
  `{ workspaceId }`; `/members` lists the people and adds one by `{ email, role? }`). The history is at
  `/audit?resource=Task&id=<id>` (it can also be filtered by `user`, the id of who made the change), newest first, as `{ items, total }`, each with `action`, `actorId`, `changed`,
  `before` and `after`.
