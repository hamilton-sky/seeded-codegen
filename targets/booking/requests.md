# Booking: requests

I need a booking system for rooms, with rooms (at `/rooms`) and their bookings (at `/bookings`).

- A room has a `name`, which is required. I can add a room, list all rooms (`GET /rooms`), look one up and
  delete one. A room that has any booking, active or cancelled, can't be deleted: that is refused as a
  conflict (409).
- A booking is for one room (`roomId`, the room's id) and a stretch of time: a `start` date and an `end`
  date. All three are required. The room must exist; if it doesn't, it is bad input (400). Both dates are
  written `YYYY-MM-DD` (for example `2031-04-10`); anything else is bad input (400). The `end` must come
  after the `start`; an `end` on or before the `start` is bad input (400).
- A booking has a `status`: `active` or `cancelled`. Every new booking is `active`; if I send a `status`
  when I make one, it is ignored.
- A room can't be booked twice for the same time. A new booking that overlaps an `active` booking of the
  same room is refused as a conflict (409), and nothing is stored. Two bookings overlap when one starts
  before the other ends: a booking that ends on the day another starts doesn't overlap it. Bookings of
  other rooms don't matter.
- I can list all bookings (`GET /bookings`), look one up (`GET /bookings/<id>`) and list one room's
  bookings (`GET /rooms/<id>/bookings`). Asking for the bookings of a room that doesn't exist says
  "not found" (404).
- I can cancel a booking with `POST /bookings/<id>/cancel`. I get the booking back with its `status`
  `cancelled`; it stays there to look up. Cancelling a booking that is already cancelled is refused as a
  conflict (409). Once a booking is cancelled, its dates are free again: the room can be booked for them.
- A booking can't be changed or deleted, only cancelled.

General rules:

- Requests and answers are JSON. When something goes wrong I get a JSON answer with an error message under
  `error`.
- The server picks every `id`. Adding a room or a booking answers 201 with what was added. Listing, looking
  up and cancelling answer 200.
- A delete that succeeds answers 204 with no body.
- Asking for something that doesn't exist says "not found" (404). Bad input says "bad request" (400). A
  conflict answers 409.
