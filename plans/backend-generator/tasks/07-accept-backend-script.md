# Add npm run accept:backend and document the new generator

Type: task
Status: resolved
Blocked by: 01, 02, 05
Test first: no
Level: 2
Acceptance: npm run build --silent && node --test plans/backend-generator/acceptance/story_6_prove_the_backend_against_the_trial_in_one_command.test.mjs
Touches: trial/accept-backend.mjs, package.json, README.md, targets/README.md
Floor: allow config

One command for Phase 1's done-when (spec.md § Story 6). It is glue proven by running it, so it has no
test of its own (`Test first: no`).

- `trial/accept-backend.mjs` (new): reads every `targets/*/target.json` (from ticket 02), or only the
  targets named on the command line (an unknown name prints the known ones and exits 1). For each target,
  in name order: remove and recreate `out/accept-backend/<target>/` (`out/` is git-ignored), run
  `node dist/backend/build.js <spec> out/accept-backend/<target>/app`; on a non-zero exit print the CLI's
  output, count the target as failed and go on. Otherwise run
  `node --test --test-reporter=tap <acceptance>` with `APP_DIR` set, parse `# pass N` and `# fail N` as
  `trial/run-seeded.mjs` does, and print `<target>: <N> passed, <M> failed`. End with `<P> passed, <F> failed`
  and exit 1 if any generation or test failed (a failed generation counts its acceptance file's tests as
  not passed), else 0. No model call.
- `package.json`: add the script `"accept:backend": "npm run build && node trial/accept-backend.mjs"`.
  Leave `build`, `gate` and the dependencies as they are.
- `README.md`: a short "v3 backend (`src/backend/`)" section after the v2 section: what it generates,
  `node dist/backend/build.js <spec.json> <outDir>` with its exit codes, `npm run accept:backend`, and links
  to `docs/adapter-manifest.md` and `targets/README.md` (both new, tickets 01 and 02). Update the "What we are building next" line only if
  it would now mislead.
- `targets/README.md`: drop its last line, "Neither exists yet: ticket 07 of the backend-generator plan adds
  them.", which this ticket makes false; point to `npm run accept:backend` instead if the section needs it.
- The `Floor: allow config` line is there because adding the `accept:backend` script edits `package.json`,
  which the floor guard counts as config. Only the `scripts` entry may change.

## Not in this ticket

- Running the full bar and checking v2 still works — ticket 08.
- Wiring more targets — later phases add `target.json` files; the script picks them up unchanged.

## Done when

- `node trial/accept-backend.mjs todo` (after `npm run build`) prints `todo: 6 passed, 0 failed` and `6 passed, 0 failed`, and exits 0.
- `node trial/accept-backend.mjs nosuch` exits 1 and names the known targets.
- `package.json` has the `accept:backend` script, and `README.md` links to `docs/adapter-manifest.md` and `targets/README.md` (new in tickets 01 and 02).
- `targets/README.md` no longer says the script does not exist yet.

```check
# The conductor runs this block before review.
$ npm run build --silent && node trial/accept-backend.mjs todo
prints todo: 6 passed, 0 failed
needs network
$ node trial/accept-backend.mjs nosuch
exit nonzero
prints todo
$ node -e 'const p=require("./package.json");if(!p.scripts["accept:backend"])process.exit(1);console.log("script ok")'
prints script ok
$ grep -c -E "adapter-manifest.md|targets/README.md" README.md
exit 0
$ grep -n "Neither exists yet" targets/README.md
exit nonzero
```

## Reference

- spec.md § Story 6, § Interfaces (accept script)
- `trial/run-seeded.mjs` (read-only): the build-then-acceptance loop and the TAP parsing to copy
- `targets/README.md`, `targets/*/target.json` (new in ticket 02)
## Answer

Start commit: ababbc832c37530043b4da0311357c5cfc2c1035. `Test first: no`: the ticket is proved by running the script.

**Built**

- `trial/accept-backend.mjs` (new): reads `targets/*/target.json` in name order, or only the names on the command line. Any unknown name prints `unknown target(s): ... Known: blog, books, contacts, inventory, todo` and exits 1. Each `target.json` is checked: it must be JSON, `spec` and `acceptance` must be non-empty repo-relative paths, and both must exist. A bad one prints what is wrong and counts as 1 failure. For each target the script:
  - removes and recreates `out/accept-backend/<target>/` and runs `node dist/backend/build.js <spec> out/accept-backend/<target>/app`;
  - when generation fails, prints the CLI output and counts every `test(` in the acceptance file as failed;
  - otherwise runs `node --test --test-reporter=tap <acceptance>` with `APP_DIR`, saves the TAP to `out/accept-backend/<target>/acceptance.tap`, and parses `# pass` / `# fail` as `run-seeded.mjs` does.
  
  It prints `<target>: N passed, M failed` per target, then `P passed, F failed`, and exits 1 if anything failed. No model call.
- `package.json`: adds `"accept:backend": "npm run build && node trial/accept-backend.mjs"`. `build`, `gate` and the dependencies are unchanged.
- `README.md`: a new "v3 backend (`src/backend/`)" section after the v2 section. It covers what the generator writes, the CLI and its exit codes 0/1/2/3, `npm run accept:backend`, and links to `docs/adapter-manifest.md` and `targets/README.md`. The "What we are building next" line still points at `docs/WHAT-WE-ARE-BUILDING.md`, which is still right, so it is unchanged.

**Proof** (run fresh after the last edit)

- `npm run build --silent && node trial/accept-backend.mjs todo` printed `todo: 6 passed, 0 failed` then `6 passed, 0 failed`, and exited 0.
- `node trial/accept-backend.mjs nosuch` printed `unknown target: nosuch. Known: blog, books, contacts, inventory, todo` and exited 1.
- The `node -e` package check printed `script ok`. `grep -c -E "adapter-manifest.md|targets/README.md" README.md` printed 2 and exited 0.
- The ticket's Acceptance line (story 6) gave `# tests 6`, `# pass 6`, `# fail 0`:
  - the full `npm run accept:backend` ends with `27 passed, 0 failed` and exits 0;
  - a temporary target with an invalid spec exits non-zero and prints the CLI's `- Thing: operations must include "create".`;
  - an always-failing acceptance file gives `<name>: 0 passed, 1 failed` and a last line of `0 passed, 1 failed`;
  - `todo books` runs only those two (`12 passed, 0 failed`).
- Extra edge cases: `todo nosuch other` exits 1 and names both unknown targets. `todo todo` runs `todo` once.

**Decisions**

- The child `node --test` runs without `NODE_TEST_CONTEXT`. The first story-6 run showed that, under an outer `node --test`, the child reports to the outer runner instead of printing TAP: every target came out as `0 passed, 0 failed` and the script exited 0. A run that reports no passing test, or exits non-zero with no failure counted, now counts as 1 failure, so a silent run can never be a pass.
- A failed generation counts the acceptance file's top-level `test(` calls (at least 1) as failed, without starting anything.

**Shortcuts taken**

- The count for a failed generation is a regex over the acceptance file, not a run. A file that declares tests some other way (in a loop, or as `it(`) would be counted as 1. Running the file against a missing app would give the exact count, at the cost of a slow start-up failure.

**For later tickets**

- `targets/README.md` still ends with "Neither exists yet: ticket 07 of the backend-generator plan adds them." That file is outside this ticket's Touches, so I left it. Ticket 08, or a human, should drop the line.
- 08: `npm run accept:backend` takes about 45 s with a warm npm cache and leaves each app and its `acceptance.tap` under `out/accept-backend/<target>/` (git-ignored). Story 6's file runs it alongside temporary targets, so do not run another full `accept:backend` in parallel.

## Review findings (round 1, floor guard)

floor guard: the diff weakens the bar instead of meeting it
config: config: package.json
if a finding is intended, the ticket needs a line like: Floor: allow <category>

## Answer (round 2)

Start commit: 79be576bc1b8529c96f360764778163da3c4891c. The script, the `package.json` script and the README
section from the first build (de89b51) are already in HEAD, unchanged; this round only finishes the ticket as
the repaired plan now scopes it.

**Built**

- `targets/README.md`: dropped the last line, "Neither exists yet: ticket 07 of the backend-generator plan adds
  them." The paragraph before it already points to `npm run accept:backend` and `node trial/accept-backend.mjs
  <target> ...`, so nothing replaces it.

**Proof** (run fresh after the edit)

- `npm run build --silent && node trial/accept-backend.mjs todo` printed `todo: 6 passed, 0 failed` and
  `6 passed, 0 failed`, exit 0.
- `node trial/accept-backend.mjs nosuch` printed `unknown target: nosuch. Known: blog, books, contacts,
  inventory, todo`, exit 1.
- The `node -e` package check printed `script ok`; `grep -c -E "adapter-manifest.md|targets/README.md" README.md`
  printed 2, exit 0.
- `grep -n "Neither exists yet" targets/README.md` printed nothing, exit 1.
- Acceptance line (story 6 file): `# tests 6`, `# pass 6`, `# fail 0`.

**Decisions**

- No code change to `trial/accept-backend.mjs`: it still passes every check after ticket 06's rebuild.

**Shortcuts taken**

- none beyond the first Answer's.

**Review fixes**

- Floor guard "config: package.json": the change is the one `accept:backend` entry in `scripts`, which the
  ticket asks for; the repaired plan now carries `Floor: allow config` for it. No code change.

**For later tickets**

- The first Answer's note that 08 should drop the `targets/README.md` line no longer applies: it is done here.
