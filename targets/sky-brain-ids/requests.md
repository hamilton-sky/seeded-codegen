# sky-brain Identities: requests

No spec or workflow exists for this target yet. It is written for a later phase.

I need sky-brain's Identities feature built by the generator, so it can be compared with the version
written by hand in sky-brain.

- It should do what sky-brain's hand-written Identities feature does: the same things to add, list, look
  at, change and remove, and the same rules. The exact list of requests is taken from that feature when
  this target is wired.
- Everything belongs to a workspace, and I only ever see what belongs to my own workspace, as in the rest of
  sky-brain.
- It should fit sky-brain's code the way its own features do: the same libraries, one router per area, the
  same shared table helpers, and it must pass sky-brain's own checks (type check, tests, lint and its health
  check for duplicated code and unused exports).
