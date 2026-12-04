# Facilities work orders: requests

I run facilities for a university campus: forty buildings, a team of eight technicians and two supervisors. Broken
things get reported by email, phone and sticky notes, and urgent ones get lost. I want one app where they are
reported, picked up and closed.

We keep a list of locations: a name (no two the same) and the floor it's on (from -3 for the basements up to 40). Each
location shows how many of its work orders are still open, meaning not done and not cancelled. Anyone may add a
location; only a supervisor changes or removes one, and one with work orders can't be removed.

Anyone signed in reports a broken thing: where it is, a short title (5 to 120 characters), the details if they like
(long text, up to 4000 characters), how urgent it is (low, normal or urgent; normal if they don't say) and a photo if
they have one. Photos are uploaded first, then attached, and must be images. Every work order gets a number like
WO-00042 that counts up, so people can quote it on the phone. We keep who reported it and when.

Each work order has a time it is due: urgent ones within 4 hours of being reported, normal ones within 3 days, low ones
within 10 days. Only a supervisor can change how urgent a work order is after it was reported, and then the due time
is worked out again from when it was reported.

A work order starts as reported. A technician takes it, and it is then theirs: only they start work on it, put it on
hold while they wait for a part, carry on, and finish it. They can also give it back while they haven't started, and
it goes back to reported with nobody on it. We keep when it was finished. A supervisor can cancel a work order at any
point before it is done; the person who reported it can cancel it only while nobody has taken it. Nothing happens to
a work order after it is done or cancelled.

Its title, details, location and photo can be changed by whoever reported it or by a supervisor, but only until work
has started. Anyone signed in may comment on a work order (up to 2000 characters) while it is still open; a comment
can only be taken back by whoever wrote it or a supervisor. Only a supervisor deletes a work order, and its comments go
with it.

People sign in with their user name; staff have a role: technician or supervisor. Anyone may look at locations, work
orders and comments.

I want the work orders as a board with a column per status. Technicians want a list of their own. I want to search
work orders by words in the title or details, and find them by status, urgency, location, who has them and a range of
due times, soonest due first, a page at a time.

## The look

Build the screens with shadcn-style components (Tailwind) on a dark, compact theme, with full motion.

## The judge uses

- Resources: locations at `/locations` (`name`, `floor`, `openCount`); work orders at `/work-orders` (`number`,
  `locationId`, `title`, `details` optional, `priority` one of `low`, `normal`, `urgent`, `photo` optional, `status`,
  `reportedBy`, `assigneeId`, `createdAt`, `dueBy`, `closedAt`, `commentCount`); comments at `/comments`
  (`workOrderId`, `body`, `authorId`). Each has `id`, set by the server.
- `number` (like `WO-00042`), `reportedBy`, `assigneeId` (`null` until taken), `createdAt`, `dueBy` and `closedAt`
  (`null` until done) are set by the server and never taken from the body; `authorId` too. Times are answered in UTC,
  like `2031-04-10T09:30:00.000Z`.
- Photos: `POST /files`, a multipart form with the file under `file`, answers 201 with the upload's `id`. A work
  order's `photo` is that `id`.
- A work order's `status` is one of `reported`, `assigned`, `in-progress`, `on-hold`, `done`, `cancelled`; the server
  sets it, and a `status` sent when one is made or changed is ignored.
- Moves are `POST /work-orders/<id>/<move>`, with no body, answering the work order: `/take`, `/release`, `/start`,
  `/hold`, `/resume`, `/finish` and `/cancel`.
- Locations and work orders have `GET`, `POST`, `GET /<path>/<id>`, `PATCH` and `DELETE`; comments `GET`, `POST`,
  `GET /comments/<id>` and `DELETE`. `GET /work-orders/<id>/comments` lists a work order's comments (404 for an unknown
  one).
- `/work-orders` takes `q` (search words) and filters as query parameters: `status`, `priority`, `locationId`,
  `assigneeId` (`assigneeId=me` is the caller's own), `dueBy.gte` and `dueBy.lt`. It comes sorted by `dueBy`, a page
  at a time as `{"items": [...], "total": <n>}`, with `limit` (25 when not given) and `offset`.
- Who is calling comes in two request headers: `x-user-id` (the user name) and `x-user-role` (the role, if any).
- Answers: 201 for a new row or upload, 200 for reads, changes and moves, 204 with no body for a delete. 400 for bad
  input (a missing or wrong field, a length or floor out of range, an unknown location or photo, a photo that isn't an
  image), 401 when the caller must say who they are and did not, 403 when they did but may not, 404 for an unknown id,
  409 for a move, change or comment the rules refuse (and for a location name already taken, or a location that has
  work orders). Every error is JSON with its message under `error`.
