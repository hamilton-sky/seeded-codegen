# Follow-ups: trial-all-targets

What the run left for later: minor findings of passing reviews, the findings a level 2 ticket passed with after 2 review rounds, and Done when checks this host could not pass. Each is a candidate for a cleanup ticket.

## 02-plain-arm-runner-in-isolation (left for later)

- 1. minor plans/trial-all-targets/spec.md § Risks: a line written after the CLI's result but before it exits can set cost too (recorded with costEstimated false on exit 0); with no Yama and a readable CLI binary an agent can also ptrace it. Covered by the accepted dumpable-CLI follow-up; when carrying the § Risks wording, say this window can understate cost by up to one per-call cap per call; making the CLI non-dumpable would close it. (single review)
- 2. minor trial/phase4/run-plain.mjs (smokeCommand line 756, and the Unavailable branches of probeCommand and smokeCommand): `smoke: failed: ${p.reason}` and e.message are printed without printable(); wrap them for consistency. (single review)

## 03-seeded-arm-runner (left for later)

- 1. minor trial/phase4/run-seeded.mjs:183-184: stubPathProblem's doc comment sits above buildMinutes; move it above function stubPathProblem. (single review)
- 2. minor trial/phase4/run-seeded.mjs:276: stubs parsed from r.stdout without checking stdoutCut; add a note when stdoutCut is set. (single review)
- 3. minor trial/phase4/run-seeded.mjs:153-157: httpErrorHint works around render-custom.ts; fix the import in the generator later and record the extra prompt line in the comparison's fairness note. (single review)

## 04-judge-any-app-folder (left for later)

- 1. minor trial/phase4/judge.mjs workflows(): a stepper.mjs refusal reason takes the last output line, which for the multi-line "refusing to install" refusal is just a path; take the first line of the error instead. (single review)
- 2. minor trial/phase4/judge.mjs descendants(): an error other than ENOENT/ESRCH reading /proc/<pid>/stat (e.g. EACCES under hidepid) is thrown inside a timeout callback and crashes the judge; skip that pid. (single review)
- 3. minor trial/phase4/judge.mjs start(), startApp(): the app's npm scripts and npm start get the judge's whole process.env, and a double-forked daemon escapes killTree. Pass a filtered env. (single review)

## 05-driver-and-report-generator (left for later)

- 1. minor trial/phase4/driver.mjs lock(): three drivers started together on a stale lock can both run; before each arm start check driver.lock still holds this driver's pid and stop starting arms if not. (single review)
- 2. minor trial/phase4/driver.mjs runArm: a marker with a null pid (driver died before spawn) is counted at cap and arm_failed; the reason should say the runner may never have started and that deleting the result file lets the cell run again. (single review)
- 3. minor trial/phase4/driver.mjs startChild: the log createWriteStream has no 'error' listener; add one and record it as the run's failure. (single review)
- 4. minor trial/phase4/driver.mjs copyArtifacts/copyApp: the plain app (which could hold anything the agent wrote, including the readable sign-in token) is copied into PHASE4_RESULTS/artifacts; ticket 06 must scan artifacts for the sign-in token and other secrets before committing. (single review)

## 06-run-the-trial-and-write-the-report (left for later)

- 1. minor trial/REPORT-phase4.md Verdict line 10: "a quarter to a fifth of the cost and of the time with either model" does not hold for Opus time (40 s vs 233 s is about a sixth); say "a quarter to a sixth" or give the ratios separately. (single review)
- 2. minor trial/REPORT-phase4.md: the generated table labels seeded-opus-inventory "declared, not working" while the prose says "implemented; fails only on the field name"; add a sentence that the table's label comes from the archive workflow alone, or make report.mjs's out-of-coverage label consider which step failed (follow-up). (single review)
- 3. minor trial/REPORT-phase4.md line 95: the contacts redirect is cited as src/server/app.ts lines 12-15; in the committed artifact the handlers are lines 11-16. (single review)

## feature review (left for later)

- 1. minor trial/phase4/UI-CONTRACT.md (ticket 01): the counter example "`adjust` with the input `amount` gives `Adjust amount`" names the inventory action and suggests the wrong input name (reference spec uses `delta`); change it to a neutral action/input (e.g. `restock` with `count`) when the tracked fix lands, and consider a docs test rejecting counter names taken from the reference specs. (feature review)
- 2. minor plans/trial-all-targets/followups.md (ticket 04, item 3): out of date; judge.mjs now builds every child's environment from CHILD_ENV (ticket 05). Mark superseded. (feature review)
