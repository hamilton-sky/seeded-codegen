# Board demo: requests

We run a small support desk, and I want to see where every ticket stands at a glance. There are teams (at `/teams`) and
their tickets (at `/tickets`).

- A team has a `name`, which is required. I can add a team, list teams, look one up (`GET /teams/<id>`) and delete one. A
  team that has a ticket can't be deleted: that is a conflict (409).
- A ticket belongs to one team (`teamId`, the team's id) and has a `title` and `points` (a whole number, 0 or more, the
  effort). All three are required. The team must exist, or it is bad input (400).
- A ticket has a `status`: `new`, `triaged`, `in-progress` or `resolved`. Every new ticket starts `new`; a `status` sent
  when I make one is ignored.
- A ticket moves one way only: `new` to `triaged` with `POST /tickets/<id>/triage`, `triaged` to `in-progress` with
  `POST /tickets/<id>/start`, `in-progress` to `resolved` with `POST /tickets/<id>/resolve`, and a `resolved` ticket
  comes back to `new` with `POST /tickets/<id>/reopen`. Each answers 200 with the ticket. A move from any other state
  is refused as a conflict (409) and the ticket stays as it was.
- I can list tickets (`GET /tickets`, also filtered by `?status=`), look one up, change its `title` and `points` with
  `PATCH /tickets/<id>`, and delete one. Tickets of one team are at `GET /teams/<id>/tickets`.
- A team shows how many tickets it has (`ticketCount`) and the sum of their points (`totalPoints`).

What I want to see on screen:

- The tickets as a board, one column per status, with a button on each card to move it on, so I can run the desk without
  opening every ticket. A button, not dragging: I use the keyboard.
- A ticket I open from the board slides in beside the board instead of replacing it, and its address still opens it
  directly.
- A team's page shows its tickets in a tab beside its details, with the count on the tab.
- The first thing I see is an overview: how many teams and tickets there are, how many tickets sit in each status, and
  the points in total, with the newest tickets underneath.
- The menu runs across the top of the page: there are only two lists.

General rules:

- Requests and answers are JSON. When something goes wrong I get a JSON answer with an error message under `error`.
- The server picks every `id`. Adding answers 201 with what was added; listing, looking up, changing and moving answer
  200. A delete that succeeds answers 204 with no body.
- Asking for something that doesn't exist says "not found" (404). Bad input says "bad request" (400). A conflict
  answers 409.
