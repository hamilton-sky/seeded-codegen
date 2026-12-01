# Booking: requests

No spec or workflow exists for this target yet. It is written for a later phase.

I need a booking system for rooms.

- I can add rooms by name, list them and look one up.
- I can book a room for a stretch of time: a start date and an end date. The end must come after the start.
- A room can't be booked twice for the same time. A booking that overlaps an existing booking for that room
  is refused as a conflict, and the existing booking stays as it was.
- I can list a room's bookings, look one up and cancel one. Once a booking is cancelled, its dates are free
  again.

General rules:

- Requests and answers are JSON. When something goes wrong I get an answer with an error message.
- Asking for something that doesn't exist says "not found". Bad input says "bad request".
