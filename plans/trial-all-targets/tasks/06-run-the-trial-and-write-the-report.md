# Run the twenty cells and write REPORT-phase4.md

Type: task
Status: open
Blocked by: 01, 02, 03, 04, 05
Test first: no
Level: 3
Acceptance: npm run build --silent && node --test plans/trial-all-targets/acceptance/story_6_read_the_phase_4_report.test.mjs
Touches: trial/results-phase4/, trial/REPORT-phase4.md, README.md

Build spec.md § Story 6 and prove the bar (map.md). This ticket spends the trial's model budget (about $15 to
$25, and the driver starts no new cell past $25 recorded; spec.md § Decisions, Limits) and takes a few hours; run it in the background and resume rather than
restart. Level 3 because it spends the model budget. It changes no code: anything that would need a change
to the harness stops the ticket (step 3).

1. Before spending: `node trial/phase4/run-plain.mjs --probe` prints `isolation: ok`;
   `node trial/phase4/run-plain.mjs --smoke` prints `smoke: ok` (both use their own temp folder);
   `STEPPER_DIR` holds no install (no leftover `out/stepper-installed.json`; each judge makes a new one
   and removes it).
2. Start from a clean runs folder, so no developer run from tickets 02 to 05 is taken for a trial cell:
   the default `PHASE4_RUNS` (`/home/claude/trial-phase4`) must hold no `plain/` or `seeded/` folder and
   `trial/results-phase4/` must not exist. If either holds anything, move the runs folder aside to
   `/home/claude/trial-phase4.old-<date>` (outside the repo; never delete it) and say so in the Answer,
   with the sum of its `spend.jsonl` if it has one (that spend is not the trial's); do not touch anything
   else. The trial's ledger starts empty. Then `node trial/phase4/driver.mjs --status` prints
   `phase4: 0 of 20 cells have a result`.
3. `node trial/phase4/driver.mjs` until `phase4: 20 of 20 cells have a result`. There is no `--force`
   (the brief: one run per cell); no command reruns an arm, and `--rejudge` below reruns only the judge. A cell that failed for a model
   reason stays as it is (one run per cell). `budget_stop` results stay as they are: going past the $25
   total needs the user's say, so the report names those cells as not run.
   - A result with `infra: true` means the arm finished and only the judge failed. Clear a cause that needs
     no code change (a leftover install: `node trial/stepper.mjs remove`; a stepper checkout another run
     was using), then `node trial/phase4/driver.mjs --rejudge <cell>`, which keeps `run.json` and judges
     again with no model call.
   - If the arm run itself failed for a harness reason (`isolation_unavailable`, or a `model_error` whose
     reason is a rate limit, an outage or the CLI failing to start, rather than the model's answer), or a
     judge cause needs a code change (`trial/phase4/*.mjs`, `trial/stepper.mjs`, `trial/screenshots.py`),
     stop: set the ticket blocked, write the cell, the reason and the suspected cause in the Answer, and
     ask. This ticket's Touches do not include the harness, and it never reruns an arm.
   - After the last cell, run `claude -p "Reply with OK." --model claude-haiku-5-5 --output-format json` once
     on the host (outside the isolation). If it no longer signs in (a refresh inside a cell's discarded
     `HOME` can do that, spec.md § Risks), say so in the Answer; signing in again is the user's to do.
4. `node trial/phase4/report.mjs --write`, then write the prose in the new `trial/REPORT-phase4.md` in the manner of
   `trial/REPORT.md`: Verdict; What the numbers leave out (including the isolation limits and the
   judge-time risk from spec.md § Risks, and that eslint/jscpd/knip are not in "fits the stack");
   Out-of-coverage (inventory, per seeded cell: implemented, declared but not working, stub only,
   approximated or dropped, quoting the spec and custom file from `artifacts/`); Cleanup needed, with lines
   a reviewer would change **estimated by reading** each app and said to be estimates; any plain failure
   that traces to `UI-CONTRACT.md` rather than to the agent, and any seeded workflow failure that traces
   to the spec naming a resource or field differently from the reference spec; Reproduce. Use exactly the headings of
   spec.md § Story 6, and put the words `estimated by reading` under `## Cleanup needed`.
5. `README.md`: one line beside the `trial/REPORT.md` mention linking the new `trial/REPORT-phase4.md`.

## Not in this ticket

- Changing the generator, the spec, `trial/acceptance/*` or `targets/*/workflows/` because an arm failed:
  out of scope; the report says what failed and why.
- A second run of any cell for a better number: out of scope (one run per cell).

## Done when

- `node trial/phase4/driver.mjs --status` prints `phase4: 20 of 20 cells have a result`.
- `node trial/phase4/report.mjs --check` prints `report: 20 cells, every metric filled`.
- `npm run accept:ui` still prints `accept:ui: 6 workflows passed, 0 failed` and `npm run accept:backend`
  still prints `27 passed, 0 failed`.
- The unit tests pass.
- The verdict follows from the tables, and the cleanup section says its line counts are estimated by reading.

```check
# The conductor runs this block before review.
$ node trial/phase4/driver.mjs --status
prints phase4: 20 of 20 cells have a result
$ node trial/phase4/report.mjs --check
prints report: 20 cells, every metric filled
$ npm run accept:ui --silent
prints accept:ui: 6 workflows passed, 0 failed
needs the network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
$ npm run accept:backend --silent
prints 27 passed, 0 failed
needs the network
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
```

## Reference

- spec.md § Goal and the bar, § Story 6, § Risks
- map.md § Destination (the bar)
- `trial/REPORT.md` (tone and sections), `docs/PLAN-house-stack.md` § How we'll measure it (Phase 4)

## Answer
