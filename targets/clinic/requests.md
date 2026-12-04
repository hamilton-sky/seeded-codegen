# Clinic appointments: requests

We are a small physio and dental clinic in Lisbon. Reception books every appointment by phone or at the desk, and I
want an app for the front desk and the practitioners.

We keep our practitioners: their full name, what they do (physio, dental or general practice) and a phone number. Only
the clinic manager adds, changes or removes a practitioner, and one who has ever had an appointment can't be removed.

Patients register themselves on the tablet at the desk, so anyone may add a patient: their full name, a phone number,
an email if they have one, and any notes we keep about them (long text, up to 2000 characters, optional). After that,
only reception or the manager may change a patient, only the manager may remove one, and never one who has ever had an
appointment.

An appointment is a patient with a practitioner at a date and time, for 15, 30, 45 or 60 minutes, nothing else, and
the reason for the visit if the patient gives one (up to 500 characters). It shows when it ends. Times must always say
which time zone they are in; we work in Lisbon time, and the app should show times in Lisbon time, but whatever zone a
time is given in, the app answers it in UTC. Nobody books an appointment in the past.

Nobody is ever double-booked: a practitioner can't have two appointments that overlap, and neither can a patient, even
with two different practitioners. One appointment may start the minute the last one ends. Cancelled appointments and
no-shows don't count: their time is free again.

An appointment starts booked. When the patient comes in, reception marks them arrived, and when the visit is over the
practitioner marks it done. Reception can cancel an appointment that is still booked, and mark a patient as a no-show,
but only once the appointment's start time has passed. Nothing happens to an appointment after it is done, cancelled
or a no-show. Only reception or the manager books, moves or cancels an appointment; only a practitioner marks one done.
Its time and length can be changed while it is still booked, and the no-double-booking rule still holds. We keep who
booked each appointment.

People sign in with their user name; staff have a role: reception, practitioner or manager. Anyone may look at
practitioners, patients and appointments.

Reception wants the day's list: appointments found by practitioner, patient, status and a range of start times, sorted
by start time, a page at a time.

## The look

Build the screens with Material UI (MUI) on the calm blue "ocean" theme, with subtle motion.

## The judge uses

- Resources: practitioners at `/practitioners` (`fullName`, `specialty` one of `physio`, `dental`, `general`,
  `phone`); patients at `/patients` (`fullName`, `phone`, `email` optional, `notes` optional); appointments at
  `/appointments` (`practitionerId`, `patientId`, `startsAt`, `minutes`, `endsAt`, `reason` optional, `status`,
  `bookedBy`). Each has `id`, set by the server.
- `startsAt` and `endsAt` are date-times written like `2031-04-10T09:30:00Z` or `2031-04-10T10:30:00+01:00`; one with
  no zone is refused. The server answers them in UTC, ending in `Z`. `endsAt` is set by the server.
- An appointment's `status` is one of `booked`, `arrived`, `done`, `cancelled`, `no-show`; the server sets it, and a
  `status` sent when one is made or changed is ignored. `bookedBy` is the user who booked it, never taken from the body.
- Moves are `POST /appointments/<id>/<move>`, with no body, answering the appointment: `/arrive`, `/finish`, `/cancel`
  and `/no-show`.
- Practitioners and patients have `GET`, `POST`, `GET /<path>/<id>`, `PATCH` and `DELETE`; appointments `GET`, `POST`,
  `GET /appointments/<id>` and `PATCH`.
- Filters are query parameters: `/appointments?practitionerId=`, `patientId`, `status`, and `startsAt.gte` and
  `startsAt.lt` for a range of start times. `/appointments` comes sorted by `startsAt`, a page at a time as
  `{"items": [...], "total": <n>}`, with `limit` (20 when not given) and `offset` query parameters.
- Who is calling comes in two request headers: `x-user-id` (the user name) and `x-user-role` (the role, if any).
- Answers: 201 for a new row, 200 for reads, changes and moves, 204 with no body for a delete. 400 for bad input (a
  missing or wrong field, a length that isn't 15, 30, 45 or 60, a time with no zone or in the past, an unknown
  practitioner or patient), 401 when the caller must say who they are and did not, 403 when they did but may not, 404
  for an unknown id, 409 for a move, change or booking the rules refuse (a double booking, a move from the wrong
  status, removing someone who has appointments). Every error is JSON with its message under `error`.
