# Event listings: requests

I run a small venue and I want an app where we keep our events. Here is what an event is.

An event has a title (up to 80 characters), some notes (as long as we like, but nothing absurd; notes are optional),
when it starts and when it ends, and the price of a ticket in euros. The start and the end are a date and a time:
we type them in our own time zone and the app shows the zone next to them, but behind the scenes everything is
kept in UTC, so a person in another country sees the same moment. An event must end after it starts.

A ticket costs an exact amount of money, like 25.00 euros, never more than two decimals and never negative. We would
hate to see 24.99999 or lose a cent, so please be careful with it. Free events cost 0.

An event can have a discount for members, a percentage from 0 to 100 with up to two decimals (12.5 is fine),
and it is 0 when we don't say. The event may have a website (a web address starting with http or https) and a contact
phone number (like +44 20 7946 0001); both are optional.

Events carry labels, free words like "jazz" or "outdoor" (optional, at most 20; each one short; we keep them in lower case and a label written twice counts once).
They also say who they are for: members, guests, press, at least one and at most three.

I want to find events by their discount and by their contact phone. Events are listed by when they start, a page at a time.

People reserve places at an event: a reservation has the guest's name (up to 60 characters) and the amount paid in euros (never
negative, an exact amount like the ticket price). Each event shows how many reservations it has and what they add up
to, the smallest, the largest and the average amount; the average is rounded to the cent, and a half cent goes to the
even cent (0.015 is 0.02, and so is 0.025), which is how our accountant does it. An event with no reservations shows 0 reservations and
0.00 taken, and no smallest, largest or average. A reservation may say when it was paid (a date and time, like an event's); an event also shows how many of its reservations have been paid by now, so one marked as paid next week does not count yet. Reservations go with the event when it is deleted.

An event also shows the price for a couple, which is two tickets. A reservation can be for up to 10 seats (one when not said, never less), and it shows its total, the amount
times the seats. Both are worked out by the app, never typed, and are exact amounts like any other.

## The judge uses

- Resources: events at `/events` (`title`, `notes`, `startsAt`, `endsAt`, `ticketPrice`, `discount`, `website`, `contactPhone`,
  `labels`, `audience` one or more of `members`, `guests`, `press`, `couplePrice`, `reservationCount`, `takings`, `smallest`,
  `largest`, `average`, `paidCount`); reservations at `/reservations` (`eventId`, `guest`, `amount`, `seats`, `paidAt`, `total`). Each has `id`,
  set by the server. `couplePrice`, `total`, and the counts and amounts of an event's reservations are worked out by the
  server and ignored when sent.
- Moments are written with a zone and answered in UTC with milliseconds, like `2031-04-10T19:30:00.000Z`. An amount is
  text with two decimals, like `"25.00"`, never a JSON number. `discount` is a number, `labels` and `audience` are lists
  of text.
- `GET`, `POST`, `GET /events/<id>`, `PUT /events/<id>`, `PATCH /events/<id>` and `DELETE /events/<id>`; reservations
  `GET`, `POST`, `GET /reservations/<id>` and `DELETE /reservations/<id>`. `GET /events/<id>/reservations` lists an
  event's reservations. `/events` comes a page at a time as `{"items": [...], "total": <n>}`, sorted by `startsAt`, with
  `limit` and `offset` query parameters; it is filtered with the query parameters `discount` and `contactPhone`.
- Answers: 201 for a new row, 200 for reads and changes, 204 with no body for a delete. 400 for bad input, 404 for an
  unknown id. Every error is JSON with its message under `error`.
