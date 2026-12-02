# Clinic: requests

I run a small medical clinic and need a back office system for it: patients, doctors, rooms, the services we
charge for, medications, appointments with their consultation notes and prescriptions, and invoices with their
lines and payments.

Who uses it:

- The staff are `receptionist`s, `doctor`s, `pharmacist`s and `admin`s. Every request says who is calling and
  which of those they are. "Signed-in user" below means any of them.

Reference data:

- Patients (at `/patients`): a `name`, an optional `email`, an optional `phone`, a `birthDate` (a calendar date)
  and optional free-text `allergies`. Reception and admins can add and change patients, only an admin can delete
  one. Receptionists, doctors, pharmacists and admins can read them. I can find patients by `name`. Each patient
  shows how many appointments they have (`appointmentCount`).
- Doctors (at `/doctors`): a `name`, a `specialty` (`general`, `pediatrics`, `cardiology` or `dermatology`,
  `general` unless I say otherwise), an `email` (valid, and no two doctors share one) and a `consultFee` (a
  number, 0 or more, 80 unless I say otherwise). Only admins can add, change or delete a doctor, any signed-in
  user can read them. I can find doctors by `specialty`. Each doctor shows how many of their appointments are
  `completed` (`completedCount`).
- Rooms (at `/rooms`): a `name` (no two rooms share one), a `floor` (a whole number, 0 or more, 0 unless I say
  otherwise) and a `kind` (`consultation`, `procedure` or `lab`, `consultation` unless I say otherwise). Only
  admins can add, change or delete a room; any signed-in user can read them. I can find rooms by `kind`.
- Services (at `/services`): the things we charge for. A `name` (unique), a `price` (a number, 0 or more) and a
  `durationMinutes` (a whole number, 5 or more, 15 unless I say otherwise). Only admins can add, change or delete a
  service; any signed-in user can read them.
- Medications (at `/medications`): a `name` (unique), a `stock` (a whole number, 0 or more, 0 unless I say
  otherwise) and a `unitPrice` (a number, 0 or more). Pharmacists and admins can add and change medications; only
  admins can delete one; any signed-in user can read them.

Appointments (at `/appointments`):

- An appointment is for one patient, one doctor and one room, on a `scheduledDate` (a calendar date), at a
  `startHour` (a whole number from 8 to 17), with an optional `reason`. Appointments are never deleted: I can add,
  list, look one up and change one. I can list a patient's appointments (`GET /patients/<id>/appointments`) and a
  doctor's appointments (`GET /doctors/<id>/appointments`), and filter by `status`, `scheduledDate`, patient and
  doctor. A patient, doctor or room that has appointments can't be deleted.
- Every appointment records who booked it (the `bookedById`), which is the caller who made it.
- A doctor can't have two appointments on the same date at the same hour that aren't cancelled, and neither can a
  room. That check is more than the plain fields can say, so it is done by custom code when an appointment is
  created.
- The `status` is never set by hand: it starts at `requested`. Its steps:
  - `confirm`: `requested` to `confirmed`;
  - `check-in`: `confirmed` to `checked-in` (the button says "Check in");
  - `complete`: `checked-in` to `completed`, but only if the appointment has at least one consultation note,
    otherwise it is refused with "the doctor must write a consultation note before completing";
  - `cancel`: `requested` or `confirmed` to `cancelled`;
  - `no-show`: `confirmed` to `no-show` (the button says "Mark no-show").
- Reception and admins can add and change appointments, and any signed-in user can read them. Confirming,
  checking in and marking a no-show are for receptionists and admins. Only a doctor completes an appointment. The
  person who booked it, a receptionist or an admin can cancel it.
- Each appointment shows how many consultation notes it has (`noteCount`) and how many prescriptions
  (`prescriptionCount`).

Consultation notes (at `/consult-notes`):

- A note belongs to one appointment and has a `diagnosis` and optional `notes`. It records who wrote it (the
  `authorId`). Notes can be added, listed, looked up and changed, never deleted by hand (they go away with their
  appointment). I can list an appointment's notes (`GET /appointments/<id>/consult-notes`) and filter by
  appointment.
- A note can be added only while the appointment is `checked-in`.
- Only a doctor can add a note, only doctors and admins can read notes, and only the note's own author can change
  it.

Prescriptions (at `/prescriptions`):

- A prescription belongs to one appointment and one medication, with a `dosage` (text) and a `quantity` (a whole
  number, 1 or more). Prescriptions can be added, listed and looked up only. They go away with their appointment.
  I can list an appointment's prescriptions (`GET /appointments/<id>/prescriptions`) and filter by `status` and
  appointment. A medication that is on a prescription can't be deleted.
- A prescription can be added only while the appointment is `checked-in` or `completed`.
- It must not be made for a medication the patient is allergic to (the medication's name appears in the patient's
  `allergies` text). That check needs custom code when the prescription is created.
- A prescription has a `status`, `issued` when it is made and never set by hand. `dispense` moves `issued` to
  `dispensed`; it also takes `quantity` out of the medication's `stock` and is refused if there isn't enough, which
  is custom code. `cancel` moves `issued` to `cancelled`.
- Only doctors can add prescriptions. Doctors, pharmacists and admins can read them. Only pharmacists dispense;
  doctors and admins can cancel.

Invoices (at `/invoices`):

- An invoice belongs to one appointment (`GET /appointments/<id>/invoices` lists an appointment's invoices) and
  has a `dueDate` (a calendar date), a `taxRate` (a number from 0 to 1, 0.2 unless I say otherwise), a `subtotal`
  and a `discount`. Nobody sets the subtotal or the discount by hand, both start at 0. Invoices can be added,
  listed, looked up and changed, never deleted; filter by `status` and appointment.
- The `total` is worked out by the database: the subtotal times one plus the tax rate, minus the discount.
- Each invoice shows how many lines it has (`lineCount`) and the sum of its payments (`paidTotal`).
- An invoice has a `status`, `draft` when it is made and never set by hand. Its steps:
  - `issue`: `draft` to `issued`, but only with at least one line, otherwise it is refused with "add at least one
    line before issuing". Issuing also works out the subtotal from the lines (custom code);
  - `pay`: `issued` or `overdue` to `paid`, but only with at least one payment, otherwise it is refused with
    "record a payment first";
  - `mark-overdue`: `issued` to `overdue`;
  - `void`: `draft` or `issued` to `void`.
- There is also a custom action, `apply-discount` (button "Apply discount"), that sets the invoice's discount.
- Reception and admins can add, read and change invoices and issue and pay them. Only admins can mark one
  overdue, void one or apply a discount.

Invoice lines (at `/invoice-lines`):

- A line belongs to one invoice (`GET /invoices/<id>/invoice-lines` lists them) and one service, with a `quantity`
  (a whole number, 1 or more, 1 unless I say otherwise) and a `unitPrice` (a number, 0 or more). Its `lineTotal`,
  worked out by the database, is the quantity times the unit price. Lines can be added, listed, looked up and
  deleted, but not changed. A line can be added or deleted only while the invoice is a `draft`. They go away with
  their invoice. I can filter by invoice. A service on a line can't be deleted.
- Reception and admins can add, read and delete lines.

Payments (at `/payments`):

- A payment belongs to one invoice (`GET /invoices/<id>/payments` lists them), with an `amount` (a number, 0 or
  more) and a `method` (`cash`, `card` or `insurance`, `card` unless I say otherwise). It records who took it
  (`receivedById`). Payments can be added, listed and looked up only, and only while the invoice is `issued` or
  `overdue`. Filter by invoice and method.
- Reception and admins can add and read payments.

Things that happen by themselves:

- Every hour, every `issued` invoice whose `dueDate` is before today is marked overdue (as if someone pressed
  `mark-overdue`).
- Every day, a reminder is sent to patients with appointments that day or the next (custom code does the
  reminding, I only need it scheduled).
- Tell another system by posting to the URL in the environment variable `CLINIC_WEBHOOK_URL` whenever an
  appointment is created, cancelled or marked no-show, whenever an invoice is paid and whenever a prescription is
  dispensed.

General rules:

- Requests and answers are JSON. The server picks every `id`.
