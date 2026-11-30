# Learnings: backend-generator

Things a fresh worker would otherwise waste time rediscovering: a command that works, a
trap, a quirk of the environment. Append one or two lines, newest last, tagged with your
ticket number. Never edit or delete another line. Keep it short; a human prunes it.

- (01) The floor guard compares the ticket up to `## Answer` with the plan: a blank line added before `## Answer` counts as editing the ticket. Start `## Answer` right after the last existing line.
- (01) Correction to the line above: the floor guard compares the text above `## Answer` with the ticket at the build's start commit (not the plan commit). Keep it byte-identical to `git show <start>:<ticket>` up to `## Answer`, blank line included, apart from Status; check with diff.
- (03) `import assert from "node:assert/strict"` fails the repo build (commonjs, no esModuleInterop): use `import { strict as assert } from "node:assert"`. Read example specs from tests with `join(__dirname, "..", "..", "examples", "http")`.
- (03) The spec schema allows a ref `field` of `id` and paths like `a--b`/`posts-`: generated-name checks live in render-drizzle's `checkNames`, not in `validateApiSpec`.
- (04) `node --test test/` (a folder) fails on Node 22.23.5 ("Cannot find module .../test"); pass a quoted glob like `"test/**/*.test.ts"`. A blog generation takes about 12 s with a warm npm cache.
- (05) Probe a generated app by hand: `(PORT=4791 npm start --silent > ../log 2>&1 &)` in the app, `sleep 4`, curl, then `pkill -f src/server/main.ts`. Copy an edited `backend-runtime/*.ts` straight into the app's `src/server/` to retry without regenerating (14 s).
- (05) Postgres text cannot hold NUL (`%00` in a URL, `\u0000` in JSON): any caller text that reaches a query must be checked for it, or the driver raises 22021 and the app answers 500.
- (05) A unit test can load `backend-runtime/*.ts` directly with `require(join(__dirname, "..", "..", "backend-runtime", "http.ts"))`: Node 22.23 strips the types, and http.ts imports only types from express (not installed in the repo).
- (05) Postgres classes 22 (data exception) and 54 (program limit) are the caller-caused codes besides 23: a unique text over ~2.7 KB raises 54000 (`_bt_check_third_page`, constraint `<table>_<col>_unique`), over ~8 KB 54000 with no constraint.
- (06) To see the generated tests one by one, run `npm test` in a generated app (54 tests for the acceptance kitchen fixture, about 2 s). To check that a generated test can fail, edit the app's `src/server/*-router.ts` in place and run `npm test` again; no regeneration is needed.
- (07) A `node --test` child started from inside another `node --test` run inherits `NODE_TEST_CONTEXT` and prints no TAP summary (`# pass` is missing). Drop that variable from the child env before you parse its TAP.
- (06) Run the floor guard yourself with the repaired plan as its fourth argument: `python3 scripts/floor-guard.py <feature> NN <start> <plan-repair-commit>`; without it the ticket and its Floor line are read at the start commit and plan repairs show as ticket edits.
- (07) When the last plan repair is older than your start commit, run the floor guard without the fourth argument: with it, tickets resolved since that repair (here 06) show as ticket edits.
- (08) When the ticket has no `## Answer` yet, do not leave a blank line before the one you append: the floor guard counts everything above `## Answer` (blank lines included) as frozen ticket text.
- (10) A one-off spec for the CLI goes in the scratchpad: `node dist/backend/build.js <spec.json> <out>` (out must not exist); the generated app keeps its test, so edit `<out>/test/app.test.ts` and `npm test` there to show causality.
- (11) Postgres answers 204, not 23001, when a child row with a RESTRICT ref to the deleted row is also removed by a CASCADE ref to it; the generated router checks restrict children itself before deleting.
