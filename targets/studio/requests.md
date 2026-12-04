# Studio: requests

I run a small community studio and need to keep its rooms, bookings, volunteer shifts and van readings, at
`/rooms`, `/bookings`, `/shifts`, `/signups`, `/vehicles` and `/readings`.

**Rooms.** A room has a `name` and a number of `seats` (a whole number, 1 or more, 4 if I don't say). No two
rooms may share a name, however it is capitalised: "Blue" and "blue" are the same room, a duplicate is a
conflict (409) that says so. I can add, list, look up and change rooms. When a room is no longer used I
archive it with `POST /rooms/<id>/archive`; it then has an `archivedAt` and drops out of the list, which
shows only live rooms unless I ask for `?archived=true` (only the archived ones) or `?archived=all`. Any other
value of `archived` is bad input. `POST /rooms/<id>/restore` brings it back. An archived room can't be
changed (409), archiving an archived room or restoring a live one is a conflict (409), and no booking can be
added to an archived room (409).

**Bookings.** A booking has a `guest`, a room (`roomId`), a start day (`startsOn`) and an end day (`endsOn`),
both `YYYY-MM-DD`, the end after the start, and a `status` of `booked` or `cancelled` that starts as `booked`
(I can change it with a PATCH). The server gives every booking a `code` like `BK-2027-0042`: the year, and a
number that starts again at 1 each year; whatever I send as `code` is ignored. Two booked bookings of the same
room may not overlap in time: one that ends the day another starts is fine, and a cancelled booking does not
hold its days. An overlapping booking is a conflict (409) and nothing is stored, even when two are sent at the
same moment. The same guest may not have two booked bookings that start the same day, in any capitals (409).

**Shifts.** A shift has a `title`, a number of `slots` (default 5) and `maxHours`, the total of hours it can
give out (default 40). A signup (`/signups`) has a `volunteer`, the shift (`shiftId`) and `hours` (default 1, at
least 1), and the shift's signups are listed at `/shifts/<id>/signups`. A shift can't have more signups than
it has slots, and its signups can't add up to more hours than `maxHours`: both are conflicts (409), also when
a signup's hours are raised later.

**Vehicles.** A vehicle has a `plate`, unique whatever the capitals (409), and a `tank` in litres (default 50). A
reading (`/readings`) belongs to a vehicle (`vehicleId`) and has a `readOn` day, an `odometer` (a whole
number, 0 or more) and the `litres` filled (0 or more, never more than the vehicle's tank: bad input, 400). A
vehicle's odometer may not go down from one day to the next: a reading below an earlier day's, or above a
later day's, is bad input (400), also when a reading is edited. The readings of one vehicle are listed at
`/vehicles/<id>/readings`.

General rules:

- Requests and answers are JSON. When something goes wrong I get a JSON answer with an error message under
  `error`, and `field` when it is about one field.
- A refused request changes nothing.
- Lists answer a JSON array of rows.
- Adding something answers 201 with the new row. Listing, looking up, changing, archiving and restoring answer 200.
- A delete that succeeds answers 204 with no body.
- Asking for a row that doesn't exist says "not found" (404). Bad input says "bad request" (400).
