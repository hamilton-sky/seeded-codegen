# Acceptance: run the bar end to end and confirm v2 still works

Type: task
Status: resolved
Blocked by: 06, 07
Test first: no
Level: 1

Run the map's bar and the compatibility checks on a clean build. Change no files; if something fails,
record what and where in the Answer and stop, so the plan can send the owning ticket back.

1. `npm run accept:backend` → five target lines and `27 passed, 0 failed`, exit 0. Every generation passed
   the CLI's strict `tsc` step (the CLI exits 3 otherwise, and the script counts it as failed).
2. v2 is untouched and still builds an app: `node dist/http/build.js examples/http/todos.spec.json <tmp>`
   prints `ok: 1 resources`, and `git diff --quiet HEAD -- src/http trial/run-seeded.mjs` exits 0.
3. v1 still passes: `npm run gate` exits 0.
4. The unit tests pass: `npm run build && node --test "dist/**/*.test.js"`.

## Not in this ticket

- Fixing anything — failures go back to the ticket that owns the file.
- The plan's acceptance tests under `plans/backend-generator/acceptance/` — the conductor runs them.

## Done when

- `npm run accept:backend` prints `27 passed, 0 failed` and exits 0.
- The v2 CLI prints `ok: 1 resources` for the todos spec, and `src/http` and `trial/run-seeded.mjs` are unchanged.
- `npm run gate` and the unit tests exit 0.

```check
# The conductor runs this block before review.
$ npm run accept:backend
prints 27 passed, 0 failed
needs network
$ npm run build --silent && node dist/http/build.js examples/http/todos.spec.json "$(mktemp -d)"
prints ok: 1 resources
$ git diff --quiet HEAD -- src/http trial/run-seeded.mjs
exit 0
$ npm run gate
exit 0
$ npm run build --silent && node --test "dist/**/*.test.js"
exit 0
```

## Reference

- map.md § Destination (the bar)
- spec.md § Goal and the bar, § Migration and compatibility
## Answer

Start commit: 7cae3486b656166941ca5a988722a62a1a733769. Acceptance-only ticket: no code changed.
Round 2 started at 9550cda.

**Built**

- Nothing. Only this ticket's Status and Answer, and lines appended to `map.md` and `learnings.md`.

**Proof** (all run fresh in round 2, on a clean tree at 9550cda)

- `npm run accept:backend`: printed `blog: 5 passed, 0 failed`, `books: 6 passed, 0 failed`,
  `contacts: 5 passed, 0 failed`, `inventory: 5 passed, 0 failed`, `todo: 6 passed, 0 failed`, then
  `27 passed, 0 failed`, exit 0. Every generation passed the CLI's strict `tsc` step; the script counts a CLI
  exit 3 as failed, and nothing failed.
- `npm run build --silent && node dist/http/build.js examples/http/todos.spec.json "$(mktemp -d)"`: printed
  `ok: 1 resources, strict tsc clean, generated tests passed -> /tmp/tmp.tVK0FWx8cJ`, exit 0.
  `git diff --quiet HEAD -- src/http trial/run-seeded.mjs` exited 0.
- `npm run gate`: `1000 seed specs + 1 model-filled specs: valid, deterministic, strict tsc clean, 1001
  generated test files passed`, exit 0.
- `npm run build --silent && node --test "dist/**/*.test.js"`: `# tests 64`, `# pass 64`, `# fail 0`, exit 0.

**Decisions**

- I ran the unit tests (the whole Test command) myself, because the ticket's Done when and check block name
  them. The conductor's gate result is still the one that counts.

**Shortcuts taken**

- none

**Review fixes**

- floor guard, ticket-edit "text outside the Status line and the Answer was changed": reproduced with
  `python3 scripts/floor-guard.py backend-generator 08 7cae348` (exit 1). Cause: the ticket at 7cae348 ended
  with the Reference list and had no `## Answer` heading; round 1 appended a blank line and then `## Answer`,
  so the blank line fell before the Answer and counted as a change to the frozen text. Fix: removed that blank
  line so `## Answer` follows the Reference list directly. Checked with the guard's own `frozen()` that the
  ticket's frozen text now equals the one at 7cae348 (`True`).

**For later tickets**

- None. The bar is met. The plan's acceptance tests under `plans/backend-generator/acceptance/` are left to
  the conductor.

## Review findings (round 1, floor guard)

floor guard: the diff weakens the bar instead of meeting it
ticket-edit: plans/backend-generator/tasks/08-acceptance.md: text outside the Status line and the Answer was changed
if a finding is intended, the ticket needs a line like: Floor: allow <category>
