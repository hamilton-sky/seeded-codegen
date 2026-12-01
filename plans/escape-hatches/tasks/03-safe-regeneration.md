# Make regeneration safe: manifest, kept files, refusal, deletion and --force

Type: task
Status: resolved
Blocked by: 02
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/escape-hatches/acceptance/story_3_regenerate_without_losing_hand_written_code.test.mjs
Touches: src/backend/regen.ts, src/backend/regen.test.ts, src/backend/build.ts, src/backend/build.test.ts, trial/accept-regen.mjs, package.json, plans/backend-generator/acceptance/story_3_generate_a_house_stack_backend_with_one_command.test.mjs, plans/ui-generator/acceptance/helpers.mjs, src/backend/render-express.ts, src/backend/render-express.test.ts, src/render-golden.test.json
Floor: allow ticket-edit, config
Floor reason: two edits, both decided in the brief. ticket-edit: the CLI now also writes .codegen-manifest.json by design, so the two earlier acceptance checks (plans/backend-generator/acceptance/story_3_generate_a_house_stack_backend_with_one_command.test.mjs and plans/ui-generator/acceptance/helpers.mjs assertPhase1Files) each gain one '.codegen-manifest.json' skip entry and still pin every other file. config: package.json gains exactly one scripts entry, "accept:regen"; nothing else in package.json changes

Build spec.md § Story 3. Today `src/backend/build.ts` overwrites every rendered file; after this ticket a
regeneration can never silently lose a hand edit.

- `src/backend/regen.ts` (new), pure functions over a folder so every rule is unit-tested offline in a temp
  folder. Read the previous `.codegen-manifest.json`: missing is "no previous run"; unreadable, not valid JSON
  or not the § Interfaces shape is a refusal naming it and why, **with or without `--force`** (never treated as
  absent). Read `.codegen-keep`. `planRegen(...)` skips custom files (`*.custom.ts`), kept paths,
  `.codegen-keep` and the manifest itself entirely, then decides per generated path (spec.md § Story 3 terms):
  - not on disk → write;
  - no manifest at all and the file exists → refuse (first run into a used folder), even with `--force`;
  - manifest exists, file exists but is not listed → refuse, even with `--force`, whatever its bytes;
  - listed and unedited (on-disk sha256 = manifest) → write;
  - listed, edited, but already equal to the new output → leave, list in the new manifest;
  - listed and edited otherwise → refuse; with `--force` → write.
  And per path the manifest lists that the new spec no longer produces: gone from disk → drop; unedited →
  delete; edited → refuse, with `--force` → delete. Nothing else on disk is ever planned. `--force` changes only
  the two "listed and edited" outcomes. `applyRegen(...)` runs only when nothing was refused: writes, deletes,
  writes stubs only when absent, and writes the new manifest (sha256 of the exact bytes written, keys sorted).
  The vendored panel-frame-ui tarball (`vendor/<name>`) is a generated path like the others.
- `src/backend/build.ts`: parse `[--ui <name>] [--force]` in any order after `<outDir>` (usage line
  `usage: build <spec.json> <outDir> [--ui <name>] [--force]`); after rendering and the tarball check, plan;
  on refusals print the `- ` lines of § Story 3 (each refused path on its own line, and the way on: `--force`
  only for edited listed files; remove, rename or `.codegen-keep` for unlisted ones and first-run clashes; fix or
  remove the manifest for a broken one) and exit 4 with nothing written; otherwise apply, print
  `wrote stub:` and `note:` lines (a `src/server/*.custom.ts` whose resource declares no hooks or actions any
  more), then gate as today. Move ticket 02's stub writing into `applyRegen`.
- `trial/accept-regen.mjs` (new) and `"accept:regen": "npm run build && node trial/accept-regen.mjs"` in
  `package.json`: in `out/accept-regen/` (removed first), generate `examples/http/todos.spec.json` with one
  hook and one action added (written to `out/accept-regen/spec.1.json`, new) with `--ui todo`; record every file
  except under `node_modules/` and `dist/`; append `export const EDITED = "accept:regen";` to the custom file;
  add an optional string field to the spec (`spec.2.json`) and regenerate; then check: exit 0 and an `ok:` line,
  the custom file byte-equal to the edited one, and the explained-diff check: render both specs in memory
  (`renderBackend(buildApiModel(spec))` plus `renderWeb(..., "todo")`, the same maps build.ts writes) and let
  EXPECTED be the paths whose rendered bytes differ between spec.1 and spec.2, or exist in only one. The set of
  changed, added and removed files in the app must equal EXPECTED plus `.codegen-manifest.json` plus changes
  under `drizzle/` (new migration files and the rewritten `drizzle/meta/_journal.json`; drizzle-kit owns that
  folder), and every file in EXPECTED that spec.2 renders must be byte-equal to its rendered bytes; EXPECTED must
  include the app's `src/shared/todo.ts` and `src/db/todo-schema.ts` (new, in the app). Last line
  `accept:regen: ok — custom edit kept, <N> generated files changed, app built and tested`, or
  `accept:regen: FAILED — <why>` and exit 1.
- The two earlier acceptance checks that pin the exact set of files the CLI writes (spec.md § Decisions,
  "earlier file-set checks"): in `plans/backend-generator/acceptance/story_3_generate_a_house_stack_backend_with_one_command.test.mjs`,
  the test `rendering is deterministic: ...` (search `const written = listFiles(dir,`), and in
  `plans/ui-generator/acceptance/helpers.mjs`, `assertPhase1Files` (used by that feature's story_1, story_6 and
  edge_cases tests), add the single entry `'.codegen-manifest.json'` to the `listFiles` skip list and change
  nothing else: every other file is still compared exactly (and, in `assertPhase1Files`, by sha256), and no
  assertion, fixture or other test there changes. The second test in that story_3 file (`two generations of the
  same spec write identical files`) stays as it is: the manifest is deterministic, so it compares it too.
- `src/backend/render-express.ts` (ticket 02's router renderer): a custom hook declared with fewer parameters
  than its § Interfaces signature is assignable to it (spec.md § Story 2: the app's `tsc` checks the custom file
  against the signatures), but the router today calls the export directly (`custom.beforeCreate(body, ctx)`),
  which is TS2554 on such a hook and fails story_3's "only custom files" test at the gate. Render every hook
  call (all five hooks, every route that calls one) by first binding the export to its full § Interfaces
  function type and calling that, e.g. `const beforeCreate: (input: typeof body, ctx: HookContext) =>
  Promise<typeof body> = custom.beforeCreate; const input = await beforeCreate(body, ctx);`, so return and
  parameter types are still checked. Update `src/backend/render-express.test.ts` to pin the new lines (no
  assertion weakened), with a case covering all five hooks if none does yet. `src/render-golden.test.json`
  is in `Touches:` only to be read: the five example specs declare no hooks, so their router bytes and the
  golden hashes must not change; a hash change there is a bug in this edit, not something to re-pin.

## Not in this ticket

- Copying `targets/<t>/custom/` in `trial/accept-ui.mjs` — ticket 05.
- Any change to `drizzle-kit` handling: migrations stay as they are.

## Done when

- The unit tests pass, with `regen.test.ts` covering every row of spec.md § Edge cases marked 03, each refusal
  case both without and with `--force` (only the edited-listed-file cases change outcome), and the offline CLI
  paths in `build.test.ts` (exit 4 lists the edited path and writes nothing; exit 4 for a broken manifest even
  with `--force`; usage line).
- `npm run accept:regen` exits 0 and prints a last line starting `accept:regen: ok`.
- The diff of the two earlier acceptance files is exactly one added `'.codegen-manifest.json'` skip entry
  each (reviewer reads it), and those features' file-set tests pass against the new CLI.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run accept:regen --silent
prints accept:regen: ok
needs network
$ npm run build --silent && node --test plans/backend-generator/acceptance/story_3_generate_a_house_stack_backend_with_one_command.test.mjs plans/ui-generator/acceptance/story_1_generate_a_whole_app_and_open_it_on_one_port.test.mjs plans/ui-generator/acceptance/story_6_the_backend_generator_is_unchanged.test.mjs plans/ui-generator/acceptance/edge_cases.test.mjs
prints # fail 0
needs network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
```

## Reference

- spec.md § Story 3, § Interfaces (manifest, CLI), § Edge cases, § Decisions (manifest, `.codegen-keep`, exit 4)
- `src/backend/build.ts`, `src/backend/build.test.ts` (offline CLI test style), `trial/accept-backend.mjs`
  (script style: output lines, exit codes)

## Answer

Work started at `ae2103cc481d4daf003c46c4b8866db1a36f6fb5`. The test-only commit is `ba15ed9`
(`test(escape-hatches): 03 failing test`: `src/backend/regen.test.ts` and `src/backend/build.test.ts` only). At it
`npm run build` fails with `TS2307: Cannot find module './regen'`, and the emitted `dist/backend/build.test.js`
ran 13 pass, 4 fail: the four new CLI cases (usage line naming `--force`; exit 4 for an edited file; exit 4 for a
broken manifest; exit 4 for a first run into a used folder).

**Built**:
- `src/backend/regen.ts` (new): `MANIFEST_FILE`, `KEEP_FILE`, `manifestText(files)`, `readManifest(outDir)`,
  `readKeep(outDir)`, `planRegen(outDir, files, stubs, force)` -> `{ write, delete, refused, kept, refusals,
  stubs, notes }` (the § Interfaces four plus `refusals` = one `{path, message}` per refused path, `stubs` = stub
  paths to write, `notes` = orphaned `src/server/*.custom.ts`), and `applyRegen(outDir, plan, files, stubs)`,
  which throws on a plan with refusals, writes, deletes, writes stubs with `flag: "wx"`, then writes the manifest.
- `src/backend/build.ts`: `parseArgs` (`--ui <name>` and `--force` at most once each, any order after `<outDir>`;
  usage `usage: build <spec.json> <outDir> [--ui <name>] [--force]`); after rendering and the tarball check the
  rendered files plus `vendor/<tarball>` go through `planRegen`; refusals print `- <message>` lines and exit 4
  with nothing written; else `applyRegen`, then `wrote stub:` and `note:` lines, then the gate as before. Ticket
  02's stub loop is gone (now in `applyRegen`).
- `src/backend/regen.test.ts` (new, 23 tests) and four new CLI tests in `src/backend/build.test.ts`.
- `trial/accept-regen.mjs` (new) and the `accept:regen` script in `package.json` (the only package.json change).
- The two earlier acceptance checks: one `'.codegen-manifest.json'` skip entry each (see Extra files below).

**Proof**:
- Unit tests: `npm run build --silent && node --test "dist/**/*.test.js"` -> `# tests 270`, `# pass 270`,
  `# fail 0` (run because it is the check block's first line). `regen.test.ts` covers every § Edge cases row
  marked 03: spec adds a hook with the custom file present (file untouched; the tsc half is the gate's and needs
  the network), orphan custom file (`notes`, untouched), edited generated file (refused; `--force` writes), no
  manifest + used folder (refused with and without `--force`, even equal bytes), no manifest + empty / only
  custom, keep, unrelated (writes, manifest), unlisted file (refused with and without `--force`, both different
  and equal bytes), spec drops a resource (unedited deleted, edited refused, `--force` deletes, gone from disk
  dropped), `.codegen-keep` (never written or deleted with or without `--force`, never in the manifest, a kept
  stub not written), broken manifest (not JSON, files an array, wrong generator, bad sha256, `../` path,
  absolute path, a folder) refused with and without `--force`, `--force` with an edited custom file (untouched).
  Every refusal helper checks both `force` values, one message per refused path, `applyRegen` throws, and the
  folder snapshot is unchanged. CLI paths in `build.test.ts`: exit 4 naming the edited path, `--force` and
  `.codegen-keep`, folder unchanged; exit 4 for a broken manifest with `[]`, `--force`, `--force --ui todo`,
  `--ui todo --force`; exit 4 for a first run into a used folder with and without `--force`; usage line for `[]`,
  one arg, `--force --force`, `--ui a --ui b`, `--force --ui`, a flag in the `<outDir>` slot.
- `npm run accept:regen --silent` -> exit 0, last line
  `accept:regen: ok — custom edit kept, 8 generated files changed, app built and tested` (36 s). The app then held
  `drizzle/0001_productive_human_fly.sql` (the new migration) and the custom file ends with the `EDITED` line.
- Earlier acceptance diff: `git diff` of the two files is one line each, the `listFiles` skip list gaining
  `'.codegen-manifest.json'`. Their file-set tests: `npm run build --silent && node --test
  plans/backend-generator/.../story_3_...mjs plans/ui-generator/acceptance/story_1_...mjs .../story_6_...mjs
  .../edge_cases.test.mjs` -> `# tests 45`, `# pass 45`, `# fail 0`, exit 0.
- Not a Done when, run to see where the feature stands: the 03 rows of `plans/escape-hatches/acceptance/
  edge_cases.test.mjs` (8 tests by name pattern) -> 8 pass, 0 fail. The ticket's Acceptance command
  (`story_3_...test.mjs`) -> 19 pass, 1 fail; see For later tickets.

**Decisions**:
- `planRegen` reads the manifest and `.codegen-keep` itself (pure over a folder). An unreadable `.codegen-keep`
  (for example a folder) is refused like a broken manifest, even with `--force`: without it the run cannot know
  which paths are the person's. Not in the spec's list; the safe reading of "never write a kept path".
- The manifest shape check also rejects any listed path that is absolute, has a backslash, or an empty, `.` or
  `..` segment: an unedited stale path is deleted, and with `--force` an edited one too, so an unchecked key could
  delete a file outside the app.
- A generated (or listed stale) path holding a folder, a symlink or something unreadable is refused, even with
  `--force`: writing through a symlink would write outside the plan, and a folder would fail halfway through
  `applyRegen`.
- A custom file or kept path the manifest happens to list is skipped like any other (never deleted) and dropped
  from the new manifest.
- `kept` lists generated or listed paths left as they are because they are in `.codegen-keep` or already equal the
  new output; custom files are not in it.
- The manifest lists every generated path except custom files and kept paths: after a successful apply each such
  file holds the new output, so its hash is the new content's.
- Refusal lines carry the path first, then why and the way on (`--force` only for listed edited files, remove /
  rename / `.codegen-keep` for unlisted and first-run clashes, plus "generate into a new folder" for first runs,
  "fix it or remove it" for a broken manifest). Only `- ` lines are printed on exit 4, as on exit 2.
- `note:` covers every `src/server/*.custom.ts` on disk with no stub in the new spec (a resource that lost its
  hooks and actions, or was dropped).
- `accept-regen.mjs` takes its "before" snapshot after appending the edit (the ticket lists record, then edit),
  so a difference is one the regeneration made and the custom file is compared byte-for-byte separately. drizzle
  changes allowed: added files under `drizzle/` and a rewritten `drizzle/meta/_journal.json`; any other drizzle
  change fails the check.

**Shortcuts taken**:
- The manifest is written with a plain `writeFileSync`, not write-then-rename: a crash in that one call leaves a
  truncated manifest, which the next run refuses ("not valid JSON") rather than misreads. Worth upgrading if runs
  are ever killed mid-write in practice.
- Stale deletions leave empty folders behind (they may be the person's). Harmless for tsc and the gate.

**For later tickets**:
- Round 2 (below, **Review fixes**) changed how the router calls hooks: each is bound to its full § Interfaces type
  first (`const beforeCreate: (...) => ... = custom.beforeCreate;`), so a hand-written hook with fewer parameters
  compiles. Ticket 05's inventory `item.custom.ts` may declare narrower hooks. Actions were never affected.
- A custom file left after its resource drops all hooks and actions still imports `./hooks.ts`, which the new
  spec no longer renders (and the run deletes when unedited), so the gate's tsc fails on it (exit 3). The spec
  accepts this (the acceptance test uses `expect: null`); the `note:` line names the file.
- `planRegen`/`applyRegen` take `ReadonlyMap<string, string | Uint8Array>`; the CLI adds `vendor/<tarball>` to the
  map before planning.

Extra file: none beyond `Touches:` (the two acceptance files and `package.json` are in it, under `Floor: allow
ticket-edit, config`).

**Round 2 (after the plan repair widened `Touches:` with the router renderer).** Work restarted at
`8065e13dcd071859f9b2f1a9d2afe5a3dac4f445`; the test-only commit for this round is `91c8188`
(`src/backend/render-express.test.ts` only). At it the router test ran 37 pass, 7 fail, each failing on the
missing `const <hook>: (...) => ... = custom.<hook>;` line.

**Built (round 2)**: `src/backend/render-express.ts` renders every hook call (all five hooks, every route: POST /,
PUT, PATCH, each counter, DELETE) as a local bound to the full § Interfaces type and a call through it, e.g.
`const beforeCreate: (input: typeof body, ctx: HookContext) => Promise<typeof body> = custom.beforeCreate;` then
`const input = await beforeCreate(body, ctx);`; `type Change` is imported from `./hooks.ts` when beforeUpdate is
declared. `src/backend/render-express.test.ts`: the hook tests now pin the binding lines and the calls through
them (no assertion removed), plus a new test rendering all five hooks that checks every binding, its count per
route, and that no `custom.<x>(` direct call is left.

**Review fixes**:
- Round 1 (acceptance story_3 test 8, `... only custom files ...`): fixed by the router change above.
  `npm run build --silent && node --test plans/escape-hatches/acceptance/story_3_regenerate_without_losing_hand_written_code.test.mjs`
  -> `# tests 20`, `# pass 20`, `# fail 0`, exit 0.

**Proof (round 2, all run after the last edit)**:
- `npm run build --silent && node --test "dist/**/*.test.js"` -> `# tests 271`, `# pass 271`, `# fail 0`
  (includes the golden test; `src/render-golden.test.json` unchanged since the base commit, so the five example
  specs' router bytes did not move).
- `npm run accept:regen --silent` -> exit 0, last line
  `accept:regen: ok — custom edit kept, 8 generated files changed, app built and tested` (its spec declares a hook,
  so the gate's tsc compiled the new bound calls against the generated stub).
- The four earlier file-set acceptance files -> `# tests 45`, `# pass 45`, `# fail 0`, exit 0. `git diff
  ae2103cc..` of the two earlier acceptance files: one changed line each, the skip list gaining
  `'.codegen-manifest.json'`.

**Decisions (round 2)**: the bound types use the route's locals (`typeof body`, `typeof row`) rather than
importing the shared and db types, so the router gains no imports beyond `type Change`; the counter route has no
body, so its beforeUpdate binding takes `Change<never>` (every `Change<X>` hook is assignable to it, and row and
ctx types are still checked). afterUpdate binds `(row: typeof row, before: typeof row, ...)`, both the loaded row
type, since a type query on the narrowed `updated` is not reliable.


**Round 3 (quality review findings).** Work restarted at `cf2215c`; the test-only commit for this round is
`d5c3fcd` (`src/backend/regen.test.ts` only). At it `dist/backend/regen.test.js` ran 23 pass, 5 fail: the three
symlinked-folder cases (`got []` / `link/other.txt` not refused), the edited-after-planning case (`Missing
expected exception`), and the empty-input shape test (no `seen` yet).

**Built (round 3)**: `src/backend/regen.ts`: `parentProblem(outDir, path)` lstats every folder from `outDir` to
the path and names the first that is a symlink, not a folder, or unreadable; `onDisk` runs it first, so a
generated or listed path under such a folder is `other` and refused with or without `--force`, and a planned stub
under one is refused too. `RegenPlan` gains `seen` (each path to write or delete -> its sha256 when planned, null
when absent); `applyRegen` rechecks every write and delete path against it before touching anything, then again
just before each write or delete, and rechecks each stub's folders before writing it; a mismatch throws naming
the path. `src/backend/build.ts`: an `applyRegen` throw prints `- <message>` and exits 4 (it used to be an
uncaught exception). `src/backend/regen.test.ts`: five new tests (stale listed path under a symlinked folder,
the reviewer's probe, outside folder unchanged; generated path listed and new under a symlinked folder; stub under
a symlinked `src/server`; a parent that is a file; a write, a delete and a new file edited after planning: throws,
nothing written), and the empty-input test pins `seen: {}`.

**Review fixes (round 3)**:
1. blocker, symlinked folders: fixed as above. The reviewer's probe is the first new test: both `link/victim.txt`
   (wrong hash) and `link/other.txt` (right hash) are refused with and without `--force`, the message names the
   symlink, `applyRegen` throws, and the outside folder's snapshot is unchanged.
2. minor, file edited between plan and apply: rechecked rather than accepted (see Built). The recheck narrows the
   window to the gap between one `lstat`/hash and the write that follows it; that remainder is listed under
   Shortcuts below, not as a code comment (the build guide keeps shortcuts in the Answer).

**Proof (round 3, all run after the last edit)**:
- `npm run build --silent && node --test "dist/**/*.test.js"` -> `# tests 276`, `# pass 276`, `# fail 0`;
  `src/render-golden.test.json` unchanged.
- `npm run accept:regen --silent` -> exit 0, last line
  `accept:regen: ok — custom edit kept, 8 generated files changed, app built and tested`.
- The four earlier file-set acceptance files -> `# tests 45`, `# pass 45`, `# fail 0`, exit 0; `git diff
  ae2103cc.. --stat` of the two earlier acceptance files: 1 line changed in each.
- Not a Done when: `story_3_regenerate_without_losing_hand_written_code.test.mjs` -> 20 pass, 0 fail.

**Shortcuts taken (round 3)**: the recheck is check-then-act, not atomic: a file edited, or a folder swapped for
a symlink, in the microseconds between a path's recheck and its write or delete still wins. Closing that needs
`openat`-style folder handles, which Node does not offer; worth it only if something else writes into the app
folder while a generation runs. If an apply stops halfway on a recheck, the files already written hold the new
output and the old manifest stays, so the next run keeps them (equal to the new output) and goes on.

Extra file: none (all of `src/backend/regen.ts`, `regen.test.ts` and `build.ts` are in `Touches:`).

**Round 4 (quality review findings, round 2).** Work restarted at `85293078faec499ce90223803cb57c123b990a77`; the
test-only commit for this round is `b73d4b6` (`src/backend/regen.test.ts` only). At it `dist/backend/regen.test.js`
ran 28 pass, 5 fail: a dangling manifest symlink (no previous run assumed, three paths refused as "first run"
instead of the manifest), a manifest symlink to another app's manifest (read as this app's, nothing refused), a
`.codegen-keep` symlink (nothing refused), the post-planning manifest symlink (`outside/created.json` created),
and the halfway apply (`EEXIST ...` with no word of what was already written).

**Built (round 4)**: `src/backend/regen.ts`: `readOwnFile(outDir, name)` lstats the file first and returns an
error for a symlink (`is a symlink, not a file of this app`) or anything not a regular file; `readManifest` and
`readKeep` both go through it, so planRegen refuses either one as a symlink, dangling or not, with or without
`--force` ("fix it or remove it"). applyRegen writes the manifest to `.codegen-manifest.json.<pid>.tmp` with
`flag: "wx"` (fails on any existing file or link, never follows one), then `renameSync`s it over the manifest
name, which replaces a link there rather than writing through it. `.codegen-keep` is now read before the first
write rather than after the last. When a write, delete or stub fails after something was already written or
deleted, applyRegen records the files it wrote (previous manifest, minus deleted paths, plus written paths with
their new sha256) through the same safe write, then throws `<cause>; N file(s) were already written or deleted
before it stopped (...); .codegen-manifest.json now records them, so running the same command again finishes the
generation` (or says the manifest could not be updated, and why). A throw before anything changed is unchanged.
`src/backend/build.ts`: the header comment says exit 4 can also follow a halfway apply and that its `- ` line
says what was written; the CLI already prints the applyRegen message as `- <message>`, exit 4.
`src/backend/regen.test.ts`: five new tests (dangling manifest symlink; manifest symlink to another app's valid
manifest, that app unchanged; `.codegen-keep` symlink dangling and to a file; manifest replaced by a symlink
after planning: nothing created outside, the manifest a regular file, no temp file left; halfway apply on a
first run and on a regeneration: the message, the person's file kept, and the same run again refuses nothing and
finishes).

**Review fixes (round 4)**:
1. major, manifest followed a symlink: fixed as above, both halves (read: refuse; write: temp + rename), and the
   same lstat check for `.codegen-keep`. The reviewer's two probes are the first two new tests.
2. minor, halfway apply said nothing of what was written: the message now says how many files were written or
   deleted. Saying "the next run recovers" was not true before: a newly generated file written before the stop
   is not in the old manifest, so the next run refused it as unlisted. So the apply now records what it wrote
   before throwing, and the test proves the same run again refuses nothing and finishes.

**Proof (round 4, all run after the last edit)**:
- `npm run build --silent && node --test "dist/**/*.test.js"` -> `# tests 281`, `# pass 281`, `# fail 0`;
  `git diff --stat ae2103cc -- src/render-golden.test.json` empty.
- `npm run accept:regen --silent` -> exit 0, last line
  `accept:regen: ok — custom edit kept, 8 generated files changed, app built and tested`.
- The four earlier file-set acceptance files -> `# tests 45`, `# pass 45`, `# fail 0`; `git diff ae2103cc` of the
  two earlier acceptance files: one line each, the skip list gaining `'.codegen-manifest.json'`.
- Not a Done when: `story_3_regenerate_without_losing_hand_written_code.test.mjs` -> 20 pass, 0 fail.

**Decisions (round 4)**: a symlinked manifest is refused rather than read, even when it points at a valid
manifest inside the app: nothing writes one that way, and reading it would let another app's record decide
deletions here. The temp name carries the pid and uses `wx` instead of removing a leftover first, so a file the
person happens to have at that name is never deleted (the run throws EEXIST instead).

**Shortcuts taken (round 4)**: if the final manifest write itself fails (after every file was written), the old
manifest stays and the error is the raw one; the next run then refuses newly added files as unlisted. Worth
handling only if that write is seen to fail in practice (it is the same folder the run just wrote into).

## Review findings (round 1, acceptance tests)

the acceptance tests this ticket's `Acceptance:` line maps to it fail: `npm run build --silent && node --test plans/escape-hatches/acceptance/story_3_regenerate_without_losing_hand_written_code.test.mjs`. the tester wrote them from spec.md, so make them pass; you cannot change them. if one asks for something spec.md does not say, add `## Ask: po` naming the test and the spec line, and stop. the last lines:

  ...
# Subtest: an unedited stale file is deleted when the spec drops its resource
ok 16 - an unedited stale file is deleted when the spec drops its resource
  ---
  duration_ms: 5515.352687
  type: 'test'
  ...
# Subtest: an edited stale file is refused without --force
ok 17 - an edited stale file is refused without --force
  ---
  duration_ms: 240.079386
  type: 'test'
  ...
# Subtest: a listed file already gone from disk is dropped from the manifest
ok 18 - a listed file already gone from disk is dropped from the manifest
  ---
  duration_ms: 5726.337753
  type: 'test'
  ...
# Subtest: a custom file whose resource no longer declares hooks or actions is left as it is, with a note: line
ok 19 - a custom file whose resource no longer declares hooks or actions is left as it is, with a note: line
  ---
  duration_ms: 3554.137761
  type: 'test'
  ...
# Subtest: a changed schema adds a migration, and drizzle/ is never in the manifest
ok 20 - a changed schema adds a migration, and drizzle/ is never in the manifest
  ---
  duration_ms: 6358.100183
  type: 'test'
  ...
1..20
# tests 20
# suites 0
# pass 19
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 117088.616932

## Attempt note

Round 1 send-back (acceptance story_3 test 8, `no manifest, a folder holding only custom files, .codegen-keep and
unrelated files: the run writes`). Not fixed: the fix is outside this ticket's `Touches:`.

- Reproduced: `npm run build --silent && node --test --test-name-pattern="only custom files"
  plans/escape-hatches/acceptance/story_3_regenerate_without_losing_hand_written_code.test.mjs` -> 0 pass, 1 fail:
  `should exit 0; got 3`, `src/server/note-router.ts(20,51): error TS2554: Expected 1 arguments, but got 2.`
  Also reproduced by hand with the notes spec into a fresh folder holding only the test's custom file: exit 3, same
  tsc line. Regeneration itself is right: the files and the manifest are written, then the gate fails.
- Cause: the generated router calls the custom module's export directly, `const input = await
  custom.beforeCreate(body, ctx);` (`src/backend/render-express.ts` line 70; the other hook calls are rendered
  the same way). The test's custom file exports `beforeCreate(input: any)` with one parameter, which is assignable
  to the § Interfaces signature (TypeScript allows fewer parameters), but a direct two-argument call on the
  narrower export is TS2554. Actions are not affected: `actionRoute(load, custom.archive, ctx)` passes the function
  as a value, so the test's zero-parameter `archive()` compiles.
- Experiment (scratch copy of the generated app only, nothing in the repo changed): replacing line 20 with
  `const beforeCreate: (input: typeof body, ctx: HookContext) => Promise<typeof body> = custom.beforeCreate;
  const input = await beforeCreate(body, ctx);` makes the app's `tsc -p tsconfig.json --noEmit` exit 0, and still
  checks the export against the signature (return type, parameter types).
- Needed: the router renderer binds each hook export to its § Interfaces function type before calling it (all
  five hooks), i.e. `src/backend/render-express.ts`, its tests (`src/backend/render-express.test.ts`) and the
  golden hashes (`src/render-golden.test.json`) that pin the router bytes. None is in this ticket's `Touches:`,
  and it is ticket 02's code, so it is more than the one Extra file the guide allows.
- Options: (1) widen ticket 03's `Touches:` with those three files; (2) a new ticket for the router change, and
  block 03 on it (03's code is otherwise complete: 270/270 unit tests, `accept:regen` ok, 19/20 of story_3);
  (3) decide the acceptance fixture is wrong (needs the tester/po; spec.md line 84 says tsc "checks the custom file
  against the signatures", which a one-parameter hook satisfies by assignability, so I read the test as right).

## Review findings (round 1, single review)

SPEC
- The unit tests pass, with regen.test.ts covering the Edge cases rows marked 03 and the offline CLI paths in build.test.ts: MET
- npm run accept:regen exits 0 and its last line starts accept:regen: ok: MET
- The two earlier acceptance files each differ by exactly one added '.codegen-manifest.json' skip entry, and those file-set tests pass: MET
- scope: OK
- test first: OK

QUALITY
1. blocker src/backend/regen.ts: planRegen and applyRegen follow symlinked folders inside outDir, so a delete or write can land outside the app folder. safePath rejects .. and absolute paths and onDisk uses lstatSync, but only the last path part is checked; a symlinked folder earlier in the path is followed. Probe: app/link -> ../outside plus a manifest listing link/victim.txt (wrong hash) and link/other.txt (right hash); planRegen(force=true)+applyRegen deleted both outside files. Without --force an unedited stale listed file is deleted the same way. Writes and stubs under a symlinked src/ also land outside. Fix: lstat every folder from outDir to the path and refuse any that is not a real folder (or compare realpathSync of the parent with realpathSync(outDir)), for every write, delete and stub path, refusing even with --force. Add regen.test.ts cases for a symlinked folder in a listed stale path and in a generated path.
2. minor src/backend/regen.ts: a file edited between planRegen hashing it and applyRegen writing it is overwritten without a refusal. Recheck the hash just before each write or delete, or accept the race and say so in a comment.

REVIEW: FAIL

## Review findings (round 2, single review)

SPEC
- The unit tests pass, with regen.test.ts covering the Edge cases rows marked 03 and the offline CLI paths in build.test.ts: MET
- npm run accept:regen exits 0 and prints a last line starting accept:regen: ok: MET
- The two earlier acceptance files each differ by exactly one added '.codegen-manifest.json' skip entry, and those file-set tests pass: MET
- scope: OK
- test first: OK

QUALITY
1. major src/backend/regen.ts (applyRegen last line; readManifest): the manifest file itself follows a symlink, so applyRegen can write outside the app folder. A dangling app/.codegen-manifest.json -> ../outside/created.json reads as ENOENT ("no previous run") and applyRegen creates outside/created.json. A symlink to another app's valid manifest is read as this app's record (deciding deletions) and then overwritten. Fix: lstat the manifest path in planRegen/readManifest and refuse (even with --force, "fix it or remove it") unless it is a regular file or absent; write the new manifest without following a link (temp file in outDir, then rename). Same lstat check for .codegen-keep. Add regen.test.ts cases for a dangling manifest symlink and a manifest symlink to a valid manifest elsewhere, checking nothing outside the app is created or changed.
2. minor src/backend/build.ts: when applyRegen throws partway (a per-file recheck after earlier writes), exit 4 says nothing was written though some files were. Make the message say some files were written and the next run recovers.

REVIEW: FAIL
