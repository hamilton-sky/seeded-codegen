# Run the seeded arm: a house-stack spec, its custom files, and the generator

Type: task
Status: resolved
Blocked by: 01, 02
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/trial-all-targets/acceptance/story_3_run_the_seeded_arm_on_the_house_stack.test.mjs
Touches: trial/phase4/run-seeded.mjs, src/phase4-seeded.test.ts

Build spec.md § Story 3. It calls the model through the new `trial/phase4/claude.mjs` (ticket 02) and puts both
documents from ticket 01 in the prompt. Model calls have no tools (`--tools ""`) and `--strict-mcp-config`,
as `trial/run-seeded.mjs` does; no isolation wrapper is needed.

- `trial/phase4/run-seeded.mjs` (new): `<target> <model>`; the same refusals as the plain runner (unknown
  target or model, `PHASE4_RUNS` inside the repo: exit 2, no call). Recreate
  `<PHASE4_RUNS>/seeded/<target>/<model>/`.
  - Schema: a deep copy of `API_SPEC_JSON_SCHEMA` (`dist/http/spec.js`) whose resource object also allows
    `hooks` (array of `HOOK_NAMES`) and `actions` (array of `{name, label?}`). `src/http/spec.ts` is not
    changed.
  - Prompt: what the generator is (it writes the whole app; the model writes only the spec and, for declared
    hooks and actions, `src/server/<name>.custom.ts`), the type section of `src/http/spec.ts` read at run
    time (from `export type FieldType` up to `const fieldSchema`), `HOUSE-STACK.md`, `UI-CONTRACT.md` and the
    target's `requests.md`; it says that a rule the spec cannot express belongs in a hook or an action, not
    left out.
  - Every call passes its schema with `--json-schema <schema>` (the spec schema, later the custom-files
    schema `{files: [{path, content}]}`) and the runner reads the answer from `structured_output` in the
    CLI's JSON, never from the text `result`.
  - Every prompt is the argument of `-p`; every call after the first adds `--resume <session_id>` with the
    previous call's `session_id`. A call whose subtype is `error_max_budget_usd` ends the run as `budget`.
  - Loop, at most 3 retries in all: write `spec.<n>.json`, run `node <PHASE4_BUILD> spec.<n>.json app --ui
    <target>` (default `dist/backend/build.js`). Exit 2: send its `- ` lines back with `--resume
    <session_id>` and count a retry. Exit 0 with no hooks or actions: done. Exit 0 with hooks or actions:
    send the model each stub the build wrote (`wrote stub: <path>`) and ask, by structured output
    `{files: [{path, content}]}`, for their full contents; write only paths that are stubs, name any other
    path in `reason`, record `custom: [{path, written}]`, and build again. Exit 3 after a custom file was
    written: send the `GATE FAILED` output back and count a retry. Exit 3 with no custom file: `gate_failed`,
    no retry. Exit 4 or anything else: `gate_failed` with the output.
  - `targets/<t>/custom/` is never copied in.
  - `run.json` (spec.md § Interfaces) with cost, tokens and turns summed over every call (a call with no
    recorded `total_cost_usd` counts at its per-call cap and sets `costEstimated`, and adds 0 tokens and 0
    turns; `cacheRead`/`cacheCreation` are `null` only when no call's `usage` had the key), `startedAt`,
    `calls`, `retries` (always a number, 0 when none),
    `seconds` (calls plus generation), `spec` (the last spec file), `custom`; statuses `ok`, `spec_invalid`,
    `gate_failed`, `custom_failed` (the retry budget ran out on custom-file gate failures), `budget`,
    `model_error`, `timeout` (10 minutes per call). Print
    `seeded <target> <model>: <status> retries=<n> cost=<usd> seconds=<n>`.
- `src/phase4-seeded.test.ts` (new), with a fake CLI (`PHASE4_CLAUDE`) and a fake generator (`PHASE4_BUILD`)
  that mimics the exit codes and the `wrote stub:` lines: four invalid specs give `spec_invalid`, 3 retries,
  4 calls, each retry carrying the validator lines and resuming the session; a valid spec without hooks
  is one call and `ok`; with hooks, the stub reaches the model, only the stub path is written, an extra path
  is named in `reason`, and the build runs again; a gate failure after a custom file is retried, one
  without is not; costs and tokens are summed; the schema accepts `hooks` and `actions`; nothing from
  `targets/<t>/custom/` lands in the app; `PHASE4_RUNS` inside the repo exits 2 with no call; a budget
  subtype gives `budget`; a second call that prints no JSON makes `costUsd` the first call's cost plus the
  per-call cap, with `costEstimated` true, and its tokens the first call's alone; `retries` is a number
  in every seeded `run.json`; every test uses a temporary `PHASE4_RUNS`.

## Not in this ticket

- Judging the generated app: ticket 04.
- Out-of-coverage classification of the inventory spec: ticket 05 (from `run.json` and the judge's result).

## Done when

- `npm run build --silent && node --test dist/phase4-seeded.test.js` prints `# fail 0`.
- With a scratch runs folder, `PHASE4_RUNS=/tmp/phase4-check-03 node trial/phase4/run-seeded.mjs todo haiku`
  prints `seeded todo haiku: ok` (a real call and a real generation). It never runs against the default
  `PHASE4_RUNS`, so no developer run can be taken for the trial's `seeded-haiku-todo` cell.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test dist/phase4-seeded.test.js
prints # fail 0
$ npm run build --silent && PHASE4_RUNS=/tmp/phase4-check-03 node trial/phase4/run-seeded.mjs todo haiku
prints seeded todo haiku: ok
needs the claude CLI signed in, a model and the network (npm install in the generated app)
```

## Reference

- spec.md § Story 3, § Decisions (schema and spec doc, custom files, retry budget, limits), § Interfaces
- `trial/run-seeded.mjs` (the first trial's loop), `src/backend/build.ts` (exit codes, `wrote stub:`),
  `src/backend/render-custom.ts` (stub shape), `targets/inventory/custom/src/server/item.custom.ts` (a
  hand-written example; never given to the model) — all read-only

## Answer

Work started at 87b5731660b8f24ffefc6808b8ab437a3b77d306; the test-only commit is 2872c25.

**Built**

- `trial/phase4/run-seeded.mjs` (new): `<target> <model>`. It exits 2 with no call for a wrong argument count, an unknown target or model, a `PHASE4_RUNS` whose real path is inside the repo, or a cell whose real path leaves `PHASE4_RUNS`. It recreates `<PHASE4_RUNS>/seeded/<target>/<model>/`. It calls the CLI through `runClaude` from `claude.mjs` (`-p`, `--model`, `--output-format json`, `--max-budget-usd` 0.25/1, `--tools ""`, `--strict-mcp-config`, `--json-schema`, `--resume <previous session_id>`, 10-minute timeout). It reads answers only from `structured_output` and runs `node <PHASE4_BUILD> spec.<n>.json <abs app> --ui <target>` with cwd set to the cell. It writes `run.json` and prints the last line.
- `src/phase4-seeded.test.ts` (new): 14 tests with a fake CLI and a fake generator, each run in its own temporary `PHASE4_RUNS`.

**Proof**

- `npm run build --silent && node --test dist/phase4-seeded.test.js` printed `# tests 14`, `# pass 14`, `# fail 0`. Run after the last code edit and again just before this commit.
- `npm run build --silent && PHASE4_RUNS=/tmp/phase4-check-03 node trial/phase4/run-seeded.mjs todo haiku` printed `seeded todo haiku: ok retries=1 cost=0.01993172 seconds=82.3` (exit 0, real haiku and a real generation with npm install). Its `run.json` showed `calls: 3`, `custom: [{"path":"src/server/todo.custom.ts","written":true}]` and tokens `{6, 3810, 15832, 33426}`. `build.1.log` was a real `GATE FAILED (tsc)` on the model's custom file (`HttpError` imported from `./hooks.ts`), which went back to the model; `build.2.log` ended `ok: 1 resources, UI "todo" built, ...`. So the custom-file path and the gate retry both ran for real. The scratch folder was then deleted. Real spend for this ticket: about $0.02.
- Also run, not required: `node --test plans/.../story_3_...test.mjs` passed 12 of 12. In the edge cases (`--test-name-pattern`), all 7 seeded tests pass in their seeded parts. The one `not ok`, "spec still invalid ... every check fails no app", fails only at its driver half (`<PHASE4_RESULTS>/runs/... should exist`), which is ticket 05.

**Decisions**

- Stub paths come from the generator's `wrote stub:` lines. The custom-file call is made when there is at least one stub, not when the spec merely declares hooks: the stub is the only thing there is to send. A stub path that is not a plain relative path inside `app/` is not offered and is named in `reason`.
- The custom-file schema is exactly `{files: [{path, content}]}` (path a plain string, not an enum of the stubs), as the ticket says. A path that is not a stub, a non-string content and a path given twice are named in `reason`. When a path is given twice, the last copy is written.
- "Exit 3 after a custom file was written" means any entry of `custom` has `written: true` so far. When the model returned `files: []` and the gate fails, the status is `gate_failed` with no retry.
- In the custom phase, an exit other than 0 or 3 is `gate_failed` with the output. So is exit 3 on the first generation, even when stubs were written.
- A successful call whose JSON has no `structured_output`, and a custom answer without a `files` array, are `model_error`. Neither is retried.
- A call whose cost is estimated (no JSON, no `total_cost_usd`, or a cut stdout) adds 0 tokens and 0 turns, as the ticket says.
- `spec` is the absolute path of the last spec file written, even when that spec was invalid (`spec_invalid`). `app` is the app path when `app/` exists at the end, else `null`. The generator writes nothing on exit 2, so `spec_invalid`, and `budget` or `model_error` before the first generation, give `null`.
- Each generation's output is kept as `build.<n>.log` in the cell, for debugging. A gate failure goes back to the model from its `GATE FAILED` line onwards, cut to 16,000 characters (head and tail). The reason in `run.json` is the last 20 lines of the output.
- `PHASE4_BUILD` is resolved against the caller's cwd. The default is `<repo>/dist/backend/build.js`.

**Shortcuts taken**

- `realPathOf`, `inside`, `wiredTargets` and `printable` are copied from `run-plain.mjs`, not shared, because `claude.mjs` is outside this ticket's `Touches:`. If a third runner needs them, they are worth moving into `claude.mjs`.
- The generation has no timeout of its own, since the spec gives none. A hung `npm install` would hang the run until the driver kills it.

**For later tickets**

- 05: `run.json` `spec` is an absolute path, `custom` is `[{path, written}]`, and `retries` is always a number. Each cell folder also holds `spec.<n>.json` and `build.<n>.log`, which are good seeded artifacts.
- 05/06: one real haiku todo cell cost about $0.02 and took 82 s, most of it npm install and the gate. The model may declare hooks even where the reference spec has none, so expect custom-file calls on every target, not only inventory.

## Review findings (round 1, single review)

SPEC
- `npm run build --silent && node --test dist/phase4-seeded.test.js` prints `# fail 0`: MET (conductor)
- `PHASE4_RUNS=/tmp/phase4-check-03 node trial/phase4/run-seeded.mjs todo haiku` prints `seeded todo haiku: ok`: MET (conductor)
- scope: OK
- test first: OK

QUALITY
1. major trial/phase4/run-seeded.mjs generate() (line 246): the generator runs with no time limit; spawnGroup is called without timeoutMs. The gate's node --test imports the model's *.custom.ts, so a hook that never resolves (or a stalled npm install) hangs the run forever, no run.json is written and the driver's reserve stays held. Reproduced with a fake generator that hangs on its second run. Fix: pass a generous timeoutMs (a constant like CALL_MINUTES; a real run took ~80 s); when timedOut end as gate_failed with a reason naming the limit; add a test with a fake PHASE4_BUILD that never exits.
2. minor trial/phase4/run-seeded.mjs:278: readFileSync(join(app, p)) on a stub the generator printed but did not leave throws out of runCell; the run exits 1 with no run.json after money was spent. Record a note and skip that stub, as for a bad path.
3. minor plans/trial-all-targets/spec.md § Risks: the gate runs the model's custom code unconfined and its output goes back to the model in the next prompt; the Risks section does not name this. Record it in followups.md (spec.md is not this ticket's file).
4. minor plans/trial-all-targets/map.md: the 03 entry was appended under "## Open questions" after "- None." instead of with the 01/02 entries. Move it.

LEVEL: 3

REVIEW: FAIL

## Answer (round 1 fixes)

Work started at 87b5731660b8f24ffefc6808b8ab437a3b77d306. This round's test-only commits are 4fb6de2 (findings 1 and 2) and 4ff1ebc (the HttpError hint, below).

**Built**

- `trial/phase4/run-seeded.mjs`: the generator runs under a time limit, `PHASE4_BUILD_MINUTES` (default 20, a positive number of minutes up to Node's longest timer, else exit 2 with no call). When the limit passes, `spawnGroup` kills its process group, the run ends `gate_failed` and `run.json` is written, with a reason that names the limit (`the generator failed (it passed <n> minutes and was killed with its process group)`). A hung gate is never sent back to the model. A stub the generator printed but that cannot be read is skipped and named in `reason`, as a bad path is. The custom-file and gate prompts now say where `HttpError` comes from (`import { HttpError } from "./http.ts";`) when the generated `src/server/http.ts` exports it.
- `src/phase4-seeded.test.ts`: 4 new tests, 18 in all. A fake generator that never exits, on the first generation and on the second (after a custom file). Five bad `PHASE4_BUILD_MINUTES` values exit 2 with no call. A printed stub with no file, beside a real stub and on its own. The HttpError hint is in the custom-file and gate prompts when the app exports it, and absent when it does not. The fake generator got three step options: `hang`, `ghosts` and `http`.
- `plans/trial-all-targets/map.md`: the 03 line moved under Decisions so far, plus one line for this round.

**Proof**

- `npm run build --silent && node --test dist/phase4-seeded.test.js` printed `# tests 18`, `# pass 18`, `# fail 0`, run after the last code edit. Each test-only commit failed first for the right reason. At 4fb6de2: the hang test timed out after 120000 ms (the run hung until its fake generator was killed by hand), `PHASE4_BUILD_MINUTES=""` exited 0, and the ghost-stub run exited 1 with `ENOENT ... gone.custom.ts` at `run-seeded.mjs:278`. At 4ff1ebc: `the custom-file prompt names the import`.
- `npm run build --silent && PHASE4_RUNS=/tmp/phase4-check-03 node trial/phase4/run-seeded.mjs todo haiku` printed `seeded todo haiku: ok retries=1 cost=0.00913291 seconds=49.7`, exit 0. Its `run.json` showed `calls: 3`, `custom: [{"path":"src/server/todo.custom.ts","written":true}]` and `costEstimated: false`. `build.1.log` was a real tsc gate failure that went back to the model, and `build.2.log` ended `ok: 1 resources, UI "todo" built, strict tsc clean (server and web), generated tests passed`. The model's custom file imported `HttpError` from `./http.ts`. The scratch folder was deleted afterwards.
  The first real run this round, before the hint, printed `seeded todo haiku: custom_failed retries=3 cost=0.02216369 seconds=79.6`. Haiku declared `beforeCreate`/`beforeUpdate` for todo and imported `HttpError` from `./hooks.ts`, then `./errors.ts` three times. A hooks-only stub tells the model to throw `HttpError` but does not import it (`src/backend/render-custom.ts:100` imports it only when there are actions), and the gate's `Cannot find module` gives no clue where it is. Real spend this round: about $0.031.
- Also run, not required: `node --test plans/trial-all-targets/acceptance/story_3_run_the_seeded_arm_on_the_house_stack.test.mjs` passed 12 of 12.

**Decisions**

- The generator's limit is 20 minutes by default. A real todo generation took 50 to 80 s, npm install and gate included, so 20 minutes is generous and still frees the driver's reserve. `PHASE4_BUILD_MINUTES` mirrors `PHASE4_AGENT_MINUTES`, with the same validation, because a test cannot wait 20 minutes. spec.md § Interfaces does not list it yet; a later edit of the spec should add the row `PHASE4_BUILD_MINUTES | 20 | seeded runner`.
- A timeout is `gate_failed` whatever the exit code the killed group left, and it is not retried: a hung gate is not something the model's next answer is shown, and the retry budget is for validator messages and gate failures.
- The HttpError hint is read from the generated app (`^export class HttpError` in `src/server/http.ts`), not hard-coded, so it disappears if the generator moves the class. It names an import the stub already talks about. It adds no rule and nothing from `targets/<t>/custom/`. The proper fix is in the generator's stub (import `HttpError` whenever a hook is declared), which is outside this ticket.

**Shortcuts taken**

- The generator's limit is one limit per generation, not per gate step. A slow npm install and a slow test share it. Splitting them needs the generator's cooperation.

**Review fixes**

1. major, generator with no time limit: fixed as above. The limit is passed to `spawnGroup` as `timeoutMs`, `timedOut` ends the run as `gate_failed` naming the limit, and the test uses a fake `PHASE4_BUILD` that never exits on its first or its second run.
2. minor, unreadable printed stub: the read is in a `try`. On failure it records `stub "<p>" was printed but could not be read (<code>); not offered to the model` in `reason` and skips that stub. When no stub is left, there is no custom-file call. Covered by the ghost-stub test.
3. minor, § Risks: not recorded in `followups.md`, because this builder may not change it. The floor guard (`.feature-flow/feature_flow/verify/floorguard.py`, lines 300-325) passes only the ticket, `map.md`, `learnings.md` and `decisions.md` under the plans folder, and fails anything else as `ticket-edit`. So this is the follow-up for the conductor to carry into `followups.md` or spec.md § Risks:
   "The seeded generator's gate runs the model's `*.custom.ts` unconfined (tsc, then `node --test` imports it as the build user, with the network), and the gate's output goes back to the model in the next prompt. A custom file can therefore read any file the build user can (including the CLI's sign-in files) and send it out, or echo it into the gate output and so into the transcript. Confining the gate (the plain runner's namespace wrapper around `node <PHASE4_BUILD>`) would close it."
4. minor, map.md entry under Open questions: moved under Decisions so far, after the 02 entries. Relative to 87b5731 the map diff is now additions only.

**For later tickets**

- 04/05/06: the seeded runner reads `PHASE4_BUILD_MINUTES` (default 20). A cell killed there is `gate_failed`, and its reason says `it passed <n> minutes`.
- 06: the HttpError gap in hooks-only stubs is a generator issue (`src/backend/render-custom.ts:100`). It is worth a cleanup ticket: without the runner's hint, haiku lost a todo cell to it.
