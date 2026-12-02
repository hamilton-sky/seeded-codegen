# Help desk: a change

The help desk (spec attached) is live. I want these changes, and nothing else changed:

- Add an SLA policy resource, `SlaPolicy` at `/sla-policies`: a `name` and, for each priority, the number of hours
  a ticket may stay unresolved: `lowHours`, `normalHours` and `highHours` (whole numbers, 1 or more). I can add,
  list, look up, change and delete policies. Only an admin may add, change or delete a policy; anyone signed in may
  read them.
- Add a `breached` flag to tickets: a true/false value that is `false` for a new ticket, that nobody sets by hand
  (read-only), and that the system turns on.
- Add a `cancel` step to tickets: an `open` ticket can be cancelled and becomes `closed`. Only the ticket's owner
  (the reporter) may cancel it.
- Add a job that runs every hour and marks breached tickets: for every ticket that is not `resolved` or `closed`
  and whose `dueDate` is before today, set `breached`. The work of setting the flag is custom code; I only need the
  job scheduled.
