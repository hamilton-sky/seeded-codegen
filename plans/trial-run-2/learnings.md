# Learnings: trial-run-2

Things a fresh worker would otherwise waste time rediscovering: a command that works, a
trap, a quirk of the environment. Append one or two lines, newest last, tagged with your
ticket number. Never edit or delete another line. Keep it short; a human prunes it.

- (01) The new stepper main checks params at plan time in `run` too, so a declared `int` param refuses a float like `amount: 1.5`. Sanity-check a site against the real validator in a `git archive` copy of the checkout: `python stepper/main.py validate --json <wf>...` from inside it.
- (01) After the fast-forward the stepper checkout shows `?? stepper/sites/db/` (old-layout `.pyc` and `artifacts/stepper.db`); harmless, not a component.
- (01) `trial/accept-ui.mjs` refusals run before any build, so they are unit-testable with a fake STEPPER_DIR and no Python (see the old-layout case in `src/stepper-mjs.test.ts`); only the old-layout refusal exits 2, the others 1.
- (02) A test fake STEPPER_PYTHON driving the real `trial/stepper.mjs run` must answer `stepper/main.py validate --json <paths>` first; the stepper prints one bare report for one unique path and a map keyed by path for several. Tests that point TMPDIR elsewhere must create their own fixtures from a tmpdir read before the switch (`SCRATCH_BASE` in `src/web/stepper-tools.test.ts`).
- (02) A fixture beside the tests (e.g. `src/fixtures/*.json`) is not a test file to the test-first check (`floorguard.DELETED_TEST`): put it in the code commit, never in `test(...): NN failing test`, or the test commit does not count.
- (03) The floor guard flags any added `catch {}` (even `try { process.kill(...) } catch {}`); give the catch a body. A test reaching an ESM `.mjs` from the commonjs-compiled `src/*.test.ts` can spawn `node --input-type=module -e "import ..."` (see `src/acceptance-harness.test.ts`).
- (03) A name in requests.md counts once per code span: a JSON example like `{ "x": 1 }` also names `x`, so "remove `x`" checks need every span gone.
- (04) A fake `STEPPER_DIR` for anything that reaches `src/web/stepper-tools.ts` (readBook, validateWorkflows) needs the file `stepper/domains/http/register.py`, not just the folder: `checkCheckout` refuses before Python runs. Every `run-seeded.mjs` run now reads the book first, so tests running it need a fake Python answering `stepper/main.py book <chapter>`.
- (04) The real stepper reports a misspelled required param twice (`unknown_param` plus `missing_param` for the name it meant); `build.ts` prints it as one `- checks[i]` line.
- (05) Every driver run but `--status`/`--rejudge` now spawns `PHASE4_STEPPER_MJS validate` per wired target first: a fake stepper in tests must answer `validate --spec <f> --name <t> <wf>...` with `<stem>: valid` lines and `<V> valid, <I> invalid` (see `fakeStepper()` in `src/phase4-driver.test.ts`), or the driver exits 2 before any cell.
- (05) `report.mjs --compare` without `--report` writes into `trial/REPORT-phase4.md` (run 1's); always pass `--report`. `text.indexOf("## X")` also matches `### X`; search `"\n## X\n"` in report tests.
- (06) build.js's gate runs the generated tests, which sample every string field as `<field>-<n>`: a custom hook that checks a string's format (dates) fails the gate (exit 3). `.codegen-keep` + a hand-owned `test/app.test.ts` gets past it, but the generated test differs between backend and `--ui` builds (`GET /` 404 vs 302). Run an acceptance file against a gate-failed app anyway: the app is fully written and installed before the gate's test step.
