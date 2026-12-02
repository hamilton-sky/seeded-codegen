# Follow-ups: trial-run-2

What the run left for later: minor findings of passing reviews, the findings a level 2 ticket passed with after 2 review rounds, and Done when checks this host could not pass. Each is a candidate for a cleanup ticket.

## 01-move-to-the-new-stepper-main (left for later)

- 1. minor src/stepper-mjs.test.ts: the accept-ui case decides "nothing was built" by stat-ing the real repo's `out/accept-ui/todo`. If the refusal ever regressed, the test would let accept-ui start a real build in the repo's `out/` for up to 60s before the timeout. Change: run it on a repo copy, or point accept-ui's output somewhere temporary. (single review)
- 2. minor src/web/stepper-site/resource_actions.py: carried over from round 1 and still open. `amount` is declared `number` and `page` `int`, while `_execute` checks types its own way: a numeric-string `amount` passes `_execute` but is refused at validate time; a numeric-string `page` passes validate but is refused by `_execute`. Change: make `_execute` match the declared types, or note the difference. (single review)

## 02-stepper-validate-and-book (left for later)

- 1. minor, src/web/stepper-tools.ts: `HTTP_DOMAIN`, `DEFAULT_STEPPER_DIR` and the checkout check (`checkCheckout`) duplicate the same constants and check in trial/stepper.mjs, so the two can drift. Have stepper.mjs import them from the compiled module (it already loads that module for run), or note that the two must change together. (single review)
- 2. minor, src/web/stepper-tools.ts: `call()` spawns Python without `detached`. On a timeout, SIGKILL reaches Python but not any children it started, unlike `runLogged` in stepper.mjs, which kills the whole process group. Spawn it detached and kill `-pid`, as stepper.mjs does. (single review)

## 04-seeded-prompt-and-spec-checks (left for later)

- 1. minor trial/phase4/run-seeded.mjs: in the custom-file loop, a regeneration that exits 3 with `GATE FAILED (stepper validate)` (the stepper became unavailable or timed out after passing the first time) goes back to the model as a gate failure. That spends up to 3 paid retries on something the model cannot fix. Fix: end it as gate_failed with no retry when the output starts with `GATE FAILED (stepper validate)`. (single review)
- 2. minor src/backend/build.ts `oneLinePerProblem`: it drops the `missing_param` for every `did_you_mean` candidate of an `unknown_param`. With two suggestions, a genuinely missing required param could be hidden. Fix: drop only the param the `fix` names, or only the first suggestion. (single review)
- 3. minor src/backend/build.ts / src/http/spec.ts: nothing limits check steps to the `<ui>_*` and `http_*` blocks the prompt describes. Validation runs against the stepper's full registry, so a `mac_run_script` step with `confirm: true` (or `db_execute`) would validate and ship in the app. This adds no new capability, because the seeded model's custom files already run in the gate's tests, and nothing in this flow runs the checks. Fix: record it as a follow-up, or reject other action prefixes in build.ts. (single review)

## 05-driver-validates-and-report-for-run-2 (left for later)

- 1. minor trial/phase4/report.mjs: `--write --compare` without `--report` defaults to trial/REPORT-phase4.md, which is run 1's report. It silently replaces run 1's generated block with run-2 tables, and the Decisions say run 1's report is not edited. The hazard is only noted in learnings.md. Fix: refuse `--compare` without `--report`, or give it a run-2 default path. (single review)
- 2. minor trial/phase4/driver.mjs `runNode`: no timeout. A `stepper.mjs validate` that hangs (for example in Python) holds driver.lock forever. Nothing is spent, but nothing runs either. Fix: add a timeout that becomes the exit-2 "could not validate" path. (single review)
- 3. minor trial/phase4/driver.mjs `startChild`: a log `error` that fires after the child has already closed (say, disk full during the final flush) is only printed to stderr. The run's result never mentions it. Fix: note it in the result, or accept and document it. (single review)
- 4. minor trial/phase4/driver.mjs `startChild`: this predates the ticket. If `<PHASE4_RUNS>/logs` is itself a file, `mkdirSync` throws inside the Promise executor before the spawn. The whole driver then fails (exit 1, marker left), instead of failing that one cell. That errs on the side of spending less, but it falls short of the spec's "the driver goes on". Fix: catch it and finish with the same `could not write its log` error. (single review)
- 5. minor trial/phase4/driver.mjs `VALIDATE_ENV`: a hand copy of judge.mjs's unexported CHILD_ENV, so the two can drift apart. Fix: export CHILD_ENV in a later ticket that may touch judge.mjs. (single review)
- 6. minor trial/phase4/report.mjs `comparison()`: an arm-and-model row that ran no cells shows "0 / 0" for acceptance and workflows, while cost and time say "not run". Fix: use `orNotRun` for those columns too. (single review)
- 7. minor plans/trial-run-2/map.md: the ticket 05 summary sits under "## Open questions", but it is not a question. Fix: move it to the map's notes or decisions section. (single review)

## 06-room-booking-target (left for later)

- 1. minor /home/claude/seeded-codegen/backend-runtime/optional/hooks.ts: a hook now runs while holding PGlite's only lock, so a slow hook (outside I/O, a long loop) stalls every query in the app, reads included, until it returns. This follows from the design the plan chose, and it is what closes the race. The `HookContext` comment could add one line: keep a hook short, and do no outside I/O in it. (single review)

## 09-run-the-32-cells-and-write-the-report (left for later)

- 1. minor src/web/stepper-tools.ts `tryLock`: a narrow race remains when a taker is SIGKILLed while holding `<lock>.takeover`: two processes can both see the guard dead, one removes the guard the other just re-took, and the second `rmSync(p)` can remove a lock the first just took. Fix: clear a dead guard with a rename to a per-pid name and re-check its contents, or record it in followups. (single review)
- 2. minor src/web/stepper-tools.ts: `renameSync` is still imported but no longer used. Fix: drop the import. (single review)
- 3. minor src/web/stepper-tools.ts: a SIGKILL leaves `.<checkout>.stepper-lock.<pid>.new` (and maybe a `.takeover`) beside the checkout, never cleaned up. Fix: sweep files of that shape whose pid is dead, or note it. (single review)
- 4. minor trial/phase4/run-seeded.mjs: a `GATE FAILED (stepper validate)` outcome is still recorded with `infra: false`. Fix: mark it as infra, or record it in followups. (single review)

## feature review (left for later)

- 1. minor targets/orders/spec.json, targets/projects/spec.json (tickets 07, 08): requests.md says a `status` or `total` sent on create "is ignored", but zod checks the body before `beforeCreate` overwrites it, so `{customer, total: -1}`, `{customer, total: "x"}` or `{name, status: 5}` gets a 400 instead of being ignored. No acceptance test covers it. Options: narrow the two requests.md files to "a valid status/total sent on create is ignored", or keep the wording and record the gap as a generator limit. (feature review)
- 2. minor src/phase4-requests.test.ts (ticket 03): only statuses written as `.status, NNN` are held to requests.md; `deepEqual(both.map(x => x.status).sort(), [200, 409])` or `.status === 409` are not. Extend the extraction or state the limit in the header comment. (feature review)
- 3. minor targets/orders/custom/src/server/order.custom.ts (ticket 07): `place` writes an absolute stock computed from an earlier read while `cancel` uses a relative sql update; `place` is correct only because PGlite serialises transactions. Use `sql\`${products.stock} - ${quantity}\``. (feature review)
