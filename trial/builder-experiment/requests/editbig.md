# Clinic: a change

The clinic back office (spec attached) is live. I want these changes, and nothing else changed:

- Patients get an optional `insuranceNumber` (text).
- Appointments get a new step, `reschedule`: a `requested` or `confirmed` appointment goes (back) to `requested`.
  Only receptionists and admins may do it.
- Add referrals (at `/referrals`): a doctor refers a patient to a specialty. A referral belongs to one patient
  (`GET /patients/<id>/referrals` lists a patient's referrals) and one doctor (the referring doctor), and has a
  `reason` (text), a `specialty` (`general`, `pediatrics`, `cardiology` or `dermatology`) and an `urgent` flag
  (true or false, false unless I say otherwise). Referrals can be added, listed and looked up only. Only doctors
  can add one; only doctors and admins can read them.
- The clinic webhook also tells the other system when an appointment is completed.
