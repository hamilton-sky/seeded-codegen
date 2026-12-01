# Follow-ups: trial-all-targets

What the run left for later: minor findings of passing reviews, the findings a level 2 ticket passed with after 2 review rounds, and Done when checks this host could not pass. Each is a candidate for a cleanup ticket.

## 02-plain-arm-runner-in-isolation (left for later)

- 1. minor plans/trial-all-targets/spec.md § Risks: a line written after the CLI's result but before it exits can set cost too (recorded with costEstimated false on exit 0); with no Yama and a readable CLI binary an agent can also ptrace it. Covered by the accepted dumpable-CLI follow-up; when carrying the § Risks wording, say this window can understate cost by up to one per-call cap per call; making the CLI non-dumpable would close it. (single review)
- 2. minor trial/phase4/run-plain.mjs (smokeCommand line 756, and the Unavailable branches of probeCommand and smokeCommand): `smoke: failed: ${p.reason}` and e.message are printed without printable(); wrap them for consistency. (single review)
