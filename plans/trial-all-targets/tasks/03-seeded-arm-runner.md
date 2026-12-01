# Run the seeded arm: a house-stack spec, its custom files, and the generator

Type: task
Status: open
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
