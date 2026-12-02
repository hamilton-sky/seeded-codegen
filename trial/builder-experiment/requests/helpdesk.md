# Help desk: requests

I need a small help desk for a support team, with tickets (at `/tickets`) and the comments on each ticket
(at `/comments`).

Who uses it:

- The people who work the queue are `agent`s, and there are `admin`s. Anyone else who signs in is an ordinary
  user (a customer). Every request says who is calling and, if they work here, whether they are an `agent` or an
  `admin`.

Tickets:

- A ticket has a `title`, a `priority` (`low`, `normal` or `high`, `normal` unless I say otherwise), an optional
  `dueDate` (a calendar date), an `estimateHours` (a number, 0 or more, 1 unless I say otherwise) and a `rate`,
  the cost of an hour (a number, 0 or more, 50 unless I say otherwise).
- A ticket also has a `status`, which I never set myself: every new ticket is `open`. The statuses are `open`,
  `in-progress`, `resolved` and `closed`.
- A ticket has an `escalations` count, a whole number that starts at 0. Nobody sets it by hand, it only goes up
  when a ticket is escalated (see below).
- A ticket has a `cost`, which is worked out by the database from the ticket's own numbers: the estimate in hours
  times the hourly rate. Nobody sets it.
- Every ticket records who opened it (the `reporterId`). It is the person who made the request, and it never
  changes.
- Each ticket shows how many comments it has (`commentCount`) and the sum of the minutes spent on those comments
  (`totalMinutes`).
- I can add a ticket, list tickets, look one up, change one and delete one. I can list tickets filtered by their
  `status` or their `priority`.

How a ticket moves:

- `start`: an `open` ticket becomes `in-progress` (the button says "Start work").
- `resolve`: an `in-progress` ticket becomes `resolved`, but only if it has at least one comment. If it has none,
  it is refused with the message "add a comment saying what was done before resolving".
- `close`: a `resolved` ticket becomes `closed`.
- `reopen`: a `resolved` or `closed` ticket becomes `open` again.
- `escalate`: an `open` or `in-progress` ticket goes (back) to `open`, and its `escalations` goes up by one. That
  count is bumped by custom code, not by a plain field change.

Comments:

- A comment has a `body` and the number of `minutes` the agent spent (a whole number, 0 or more, 0 unless I say
  otherwise). It belongs to one ticket, and I can list the comments of one ticket (`GET /tickets/<id>/comments`)
  and filter comments by ticket. If a ticket is deleted, its comments go with it.
- I can add a comment, list comments, look one up and delete one. A comment can't be edited.
- A comment can only be added while its ticket is `open`, `in-progress` or `resolved`. Once the ticket is
  `closed`, no new comments (but old ones may still be deleted).
- Every comment records who wrote it (the `authorId`), the caller who made it.

Who may do what:

- Tickets: any signed-in user can open one. Only the ticket's own reporter, an agent or an admin can read or
  change a ticket. Only an admin can delete a ticket.
- Starting and resolving a ticket is for agents and admins. Closing a ticket is for its reporter or an admin.
  Escalating is for the ticket's reporter only. (Reopening follows the rule for changing a ticket.)
- Comments: any signed-in user can add one and any signed-in user can read them. A comment can be deleted by its
  author or by an admin.

Things that happen by themselves:

- Every hour, every `resolved` ticket whose `dueDate` is before today is closed (as if someone pressed `close`).
  A ticket with a guard that refuses is just left as it is.
- Every day, a daily digest is sent to the team (custom code writes the digest, I only need it scheduled).
- When something important happens to a ticket, tell another system: post to the URL in the environment variable
  `TICKET_WEBHOOK_URL` whenever a ticket is created or updated, whenever a ticket is resolved, and whenever a
  comment is created.

General rules:

- Requests and answers are JSON. The server picks every `id`.
