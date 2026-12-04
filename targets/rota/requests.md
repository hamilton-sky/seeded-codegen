# Volunteer rota: requests

I coordinate volunteers for a city food bank: sorting donations, the Saturday distribution, driving the van. About 200
volunteers and 40 shifts a week, organised by group chat today. I want an app where volunteers pick their own shifts.

A volunteer has a full name (2 to 100 characters), a phone number, an email if they like, and the user name they sign
in with (one volunteer per user name). Each volunteer shows how many shifts they are signed up for. Coordinators add
anyone; anyone else signed in may add only themselves, under their own user name. Only coordinators change or remove
a volunteer, and removing one removes their sign-ups too.

A shift has a title (3 to 80 characters), when it starts and when it ends (after it starts, and no longer than 12
hours; times always say their time zone, and the app answers them in UTC), and how many people it takes, 1 to 50. A
new shift can't start in the past. Each shift shows how many people are signed up and how many spots are left. Only
coordinators add, change, cancel or remove shifts. Once someone has signed up, a shift's times can't change, and it
can't take fewer people than have signed up. A shift with sign-ups can't be removed; cancel it instead, which cancels
every sign-up on it. A cancelled shift is kept as it is.

Volunteers sign themselves up for a shift; a coordinator can sign up any volunteer. Nobody signs up for a full shift
or a cancelled one, nobody is on the same shift twice, and nobody works two shifts that overlap (one may start the
minute the other ends). A sign-up can be cancelled by its volunteer or a coordinator, and cancelled sign-ups don't
count for anything: the spot is free again, and the volunteer can sign up again. We keep who made each sign-up.

People sign in with their user name; coordinators have the coordinator role. Anyone may look at volunteers, shifts and
sign-ups.

The home page should be a dashboard: how many shifts still need people, and the next shifts. I want to find shifts by
status, by a range of start times and by spots left, in time order; and sign-ups by shift, volunteer and status.

## The look

Build the screens with panel-frame-ui on the default theme, with subtle motion.

## The judge uses

- Resources: volunteers at `/volunteers` (`fullName`, `phone`, `email` optional, `userName`, `shiftCount`, the shifts
  they are confirmed on); shifts at `/shifts` (`title`, `startsAt`, `endsAt`, `cap`, `filled`, `spotsLeft`, `status`);
  sign-ups at `/signups` (`shiftId`, `volunteerId`, `status`, `signedUpBy`). Each has `id`, set by the server.
- `startsAt` and `endsAt` are date-times with a zone, like `2031-05-03T09:00:00Z`; the server answers them in UTC,
  ending in `Z`. `filled`, `spotsLeft`, `shiftCount` and `signedUpBy` are set by the server.
- A shift's `status` is one of `open`, `cancelled`; a sign-up's is one of `confirmed`, `cancelled`. The server sets
  both, and a `status` sent when a row is made or changed is ignored.
- Moves are `POST /<path>/<id>/<move>`, with no body, answering the row: `POST /shifts/<id>/cancel` and
  `POST /signups/<id>/cancel`.
- Volunteers and shifts have `GET`, `POST`, `GET /<path>/<id>`, `PATCH` and `DELETE`; sign-ups `GET`, `POST` and
  `GET /signups/<id>`. `GET /shifts/<id>/signups` and `GET /volunteers/<id>/signups` list a row's sign-ups (404 for an
  unknown one).
- Filters are query parameters: `/shifts?status=`, `startsAt.gte`, `startsAt.lt` and `spotsLeft.gte`, sorted by
  `startsAt`; `/signups?shiftId=`, `volunteerId`, `status`. Lists are plain JSON arrays.
- Who is calling comes in two request headers: `x-user-id` (the user name) and `x-user-role` (`coordinator`, if they
  are one).
- Answers: 201 for a new row, 200 for reads, changes and moves, 204 with no body for a delete. 400 for bad input (a
  missing or wrong field, a number or length out of range, a time with no zone, a shift in the past or longer than 12
  hours, an unknown shift or volunteer), 401 when the caller must say who they are and did not, 403 when they did but
  may not, 404 for an unknown id, 409 for a sign-up, move or change the rules refuse (and for a user name already
  taken, or a shift that has sign-ups). Every error is JSON with its message under `error`.
