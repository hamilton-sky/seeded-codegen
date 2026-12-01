# Make regeneration safe: manifest, kept files, refusal, deletion and --force

Type: task
Status: open
Blocked by: 02
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/escape-hatches/acceptance/story_3_regenerate_without_losing_hand_written_code.test.mjs
Touches: src/backend/regen.ts, src/backend/regen.test.ts, src/backend/build.ts, src/backend/build.test.ts, trial/accept-regen.mjs, package.json, plans/backend-generator/acceptance/story_3_generate_a_house_stack_backend_with_one_command.test.mjs, plans/ui-generator/acceptance/helpers.mjs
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
