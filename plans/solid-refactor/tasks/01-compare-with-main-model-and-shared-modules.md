# Add the comparison with main, and move the model and the shared names into their own modules

Type: task
Status: resolved
Blocked by: —
Test first: no
Level: 2
Builder: backend
Acceptance: npm run build --silent && node --test plans/solid-refactor/acceptance/story_1_generated_output_is_byte_identical_to_main.test.mjs
Touches: trial/compare-generated.mjs, src/model/, src/shared/, src/http/generate.ts, src/http/business.ts, src/backend/names.ts, src/backend/build.ts, src/backend/edit.ts, src/backend/render.ts, src/backend/render-zod.ts, src/backend/render-drizzle.ts, src/backend/render-express.ts, src/backend/render-jobs.ts, src/backend/render-rules.ts, src/backend/render-tests.ts, src/backend/render-tests-rules.ts, src/backend/render-custom.ts, src/backend/python/names.ts, src/backend/python/render.ts, src/backend/python/render-custom.ts, src/backend/python/render-fastapi.ts, src/backend/python/render-pydantic.ts, src/backend/python/render-pytest.ts, src/backend/python/render-rules.ts, src/backend/python/render-sqlalchemy.ts, src/web/render.ts, src/web/render-pages.ts, src/web/render-stepper.ts, src/web/samples.ts, src/web/kits.ts, src/web/vendor.ts

The review's P0-2 and P0-3, the two cheap P2 items in the same files, and the tool every later ticket uses to prove
it changed no byte (spec.md § Story 1, § Decisions "How byte-identity is proven"). Test first is `no`: this moves
code without changing what it does; the golden tests and the comparison prove it, and the comparison proves itself
against an older commit.

**1. `trial/compare-generated.mjs` (new)**, as spec.md § Story 1 says, in the style of `trial/accept-*.mjs` (plain
Node ESM, no dependency):

- Base: `--base <ref>`, default `git merge-base HEAD main`. Extract it with `git archive <sha> <paths> | tar -x -C
  <tmp>` (read-only for the repo), where `<paths>` are those of `src backend-runtime python-runtime web-runtime web-ui
  vendor tsconfig.json package.json` that exist at that commit (`git ls-tree --name-only <sha>`: `8b64587` has no
  `python-runtime/`),
  symlink `<tmp>/node_modules` to the repo's, compile with the repo's `node_modules/.bin/tsc -p <tmp>/tsconfig.json`.
  The branch side is the repo's own `dist/` (the check runs `npm run build` first). Remove the temp folder at the end.
- Cases: every `targets/*/spec.json`, `examples/**/*.spec.json`, `src/fixtures/*.spec.json` (spec files read from the
  working tree for both sides) × `--backend typescript|python` × no `--ui` / `--ui <target folder name, else app>`,
  each run twice into the same output folder (first generation, then regeneration). Both sides get the same env: a
  scratch `bin/npm` that exits 1 prepended to `PATH`, `CODEGEN_PYTHON` set to a path that does not exist, `PFU_TARBALL`
  unset; everything else inherited (so the stepper, when installed, validates `checks` on both sides).
- Per case: exit code, stdout, stderr (output folder path replaced by `<out>`), and the written tree (every path and
  its bytes). Then add tool output and strays to each tree (`node_modules/x`, `.venv/x`, migrations/versions/x.py,
  server/__pycache__/x.pyc, `x.tsbuildinfo`, src/server/extra.custom.ts, server/extra_custom.py, `stray.txt`)
  and compare each side's `dist/backend/check-layout.js` output and exit code on it.
- v2: for each spec that `validateApiSpec` accepts, `renderApi(buildApiModel(spec))` from each side's
  `dist/http/generate.js`, compared file by file.
- Output: one line per differing case saying what differs (exit, stdout, stderr, a path's bytes, a path on one side
  only, layout); last line `compare: <N> of <N> cases identical (<T> trees)` and exit 0, or
  `compare: <D> of <N> cases differ` and exit 1. Exit 1 too when it found no cases or the base did not compile.

**2. The model module (P0-2).** Move `buildApiModel` and the model types out of `src/http/generate.ts` into
`src/model/api-model.ts` (new), exporting `ApiModel`, `ModelResource`, `ModelField`, `ModelTransition`,
`ModelStateMachine`, `ModelAggregate` (an element of `aggs`) and `ChildLink`. Drop `store` from `ModelResource` (P2):
the v2 renderer in `generate.ts` derives `${camel(r.name)}Rows` itself where it reads `r.store`, `parent.store` and
`c.store`. `generate.ts` keeps only the v2 renderer, imports the model, and re-exports `buildApiModel` and
`type ApiModel` so `dist/http/generate.js`, the trial scripts and the tests keep working. Every non-test file that
imports the model (the list above, plus `src/backend/build.ts` and `edit.ts`) imports it from `src/model/api-model`
and uses the exported types instead of `ApiModel["resources"][number]`
(`grep -rn 'ApiModel\["resources"\]' src --include=*.ts | grep -v test` finds them).

**3. One home for shared constants and names (P0-3).** In `src/shared/`:
- `naming.ts`: `kebab`, `snake`, `tableConst`, `tableSqlName` (moved from `src/backend/names.ts`, which re-exports
  them, since tests import `./names`); `exportName` (moved from `src/http/business.ts`, which re-exports it); and
  `JS_RESERVED_WORDS`, the one list of the 48 JavaScript reserved words that `business.ts` `RESERVED` and
  `render-drizzle.ts` `TAKEN` each spell out today (the same 48). `RESERVED` becomes `JS_RESERVED_WORDS` plus the
  hook names and `identify`; `TAKEN` becomes its schema names plus `JS_RESERVED_WORDS`. Which names are refused or
  suffixed does not change.
- `constants.ts`: `INT_MIN`, `INT_MAX` (today in `render-zod.ts`, `render-express.ts` and
  `src/backend/python/render-pydantic.ts`; `render-pydantic.ts` keeps re-exporting them and `HEADER` for the other Python
  renderers).
- `headers.ts`: the "Generated by seeded-codegen" header text per language and part, used by the TypeScript backend
  renderers, the web renderers (`render.ts`, `render-pages.ts`; `kits.ts`'s `"ui"` variant and the stepper's
  `(--ui <name>)` variant if they fit without contortion), and the Python renderers (the docstring opener and the
  `#` line of `pyproject.toml` and `alembic.ini`). The v1 and v2 generators keep theirs.
- `assets.ts` (P2): one helper for the repo-root asset folders, replacing the `join(__dirname, "..", "..", ...)`
  math in `src/backend/render.ts`, `src/backend/python/render.ts` (both), `src/web/render.ts`, `src/web/kits.ts`,
  `src/web/render-stepper.ts` and `src/web/vendor.ts`.
- `src/web/render.ts`, `render-pages.ts` and `render-stepper.ts` import `kebab` from `src/shared/naming` (their first
  step off `src/backend/`); `src/backend/python/names.ts` imports from it too.

**4. Tests:** `src/shared/naming.test.ts` (new): `JS_RESERVED_WORDS` is exactly today's 48 words, `exportName` gives
today's answer for each of them, the hook names, `identify` and ordinary names (`mark-paid` → `markPaid`,
`delete` → `deleteAction`, job `delete` → `deleteJob`); `src/model/api-model.test.ts` (new): a built model's resources
have no `store`, and `buildApiModel` from `src/http/generate` is the same function as from `src/model/api-model`.

## Not in this ticket

- The target registry, capabilities and the build pipeline: ticket 03. `build.ts` changes only its model import.
- `kits.ts`'s UI option types and `uiOptionErrors`: ticket 05 (here `kits.ts` only gets the asset helper, and the
  header if it fits).
- A shared `q`/`json` string helper; splitting `renderRouter`; moving v1/v2 to `src/legacy/`: not in this feature.
- `docs/architecture.md`'s module map: ticket 06.

## Done when

- The commands.md Test command prints `# fail 0`, with no existing test file changed.
- `npm run build --silent && node trial/compare-generated.mjs` prints `cases identical` and exits 0.
- `node trial/compare-generated.mjs --base 8b64587` (the commit before PR #19) exits 1 and prints `cases differ`.
- No non-test file re-derives the model types: `grep -rn 'ApiModel\["resources"\]' src --include=*.ts | grep -v '\.test\.ts'` prints nothing.
- No file outside `src/shared/` defines `INT_MIN` or `INT_MAX`, spells out the reserved words, or does
  `__dirname, "..", ".."` asset math in the renderers listed above (reviewer reads the diff).

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node trial/compare-generated.mjs
exit 0
prints cases identical
$ node trial/compare-generated.mjs --base 8b64587
exit nonzero
prints cases differ
$ sh -c 'grep -rn "ApiModel\[\"resources\"\]" src --include=*.ts | grep -v "\.test\.ts" || echo none-left'
prints none-left
$ sh -c 'grep -rnE "const INT_(MIN|MAX) =" src --include=*.ts | grep -v "^src/shared/" || echo one-home'
prints one-home
```

## Reference

- spec.md § Story 1, § Interfaces, § Decisions
- docs/architecture-review.md § P0-2, P0-3, P2 (read-only)
- src/render-golden.test.ts and src/render-golden.test.json (read-only: the golden hashes must not move)
- trial/accept-backend.mjs (style of a trial script), src/backend/build.test.ts (how a test stubs `npm` on `PATH`)

## Answer

Work started at `b7dc906364b6b10b2dfbb0fd2feb9def29dece0a`.

**Built**

- `trial/compare-generated.mjs` (new): the byte-identity check as the ticket describes. Base from `git archive` of the
  build paths present at the base (`git ls-tree --name-only`), `node_modules` symlinked, compiled with the repo's
  `tsc`; branch side is the repo's `dist/`. 21 specs x 2 backends x (no `--ui` / `--ui <target or app>`) = 84 build
  cases, each run twice into one folder per side, with exit code, stdout, stderr (`<out>` masked) and the tree after
  each run compared, then the eight extras added and `check-layout` compared; plus 19 v2 cases (each spec whose
  `validateApiSpec` accepts on either side). Cases run 4 at a time (cpu count), both sides of a case in parallel; the
  temp folder is removed on exit and on SIGINT/SIGTERM.
- `src/model/api-model.ts` (new): `buildApiModel` and `ApiModel`, `ModelResource` (no `store`), `ModelField`,
  `ModelTransition`, `ModelStateMachine`, `ModelAggregate`, `ChildLink`.
- `src/http/generate.ts`: keeps only the v2 renderer; re-exports `buildApiModel`, `type ApiModel` (and the two types
  it exported before, `ModelTransition`, `ModelStateMachine`); derives `${camel(r.name)}Rows` through a local
  `store(r)` where it read `r.store`, `parent.store`, `c.store`.
- `src/shared/naming.ts` (new): `kebab`, `snake`, `tableConst`, `tableSqlName`, `exportName`, `JS_RESERVED_WORDS`
  (the 48 words); the export-name `RESERVED` set is `JS_RESERVED_WORDS` + the five hook names + `identify`.
  `src/backend/names.ts` re-exports the four; `src/http/business.ts` imports and re-exports `exportName`;
  `render-drizzle.ts` `TAKEN` is its schema names + `JS_RESERVED_WORDS`.
- `src/shared/constants.ts` (new): `INT_MIN`, `INT_MAX`, used by `render-zod.ts`, `render-express.ts`,
  `render-tests.ts` (a fourth copy the ticket did not list) and `python/render-pydantic.ts` (which re-exports them and
  `HEADER` for the other Python renderers).
- `src/shared/headers.ts` (new): `generatedNotice(part, change)`, `TS_BACKEND_HEADER` (render-zod, -express, -jobs,
  -drizzle, -tests), `TS_WEB_HEADER` (web render.ts, render-pages.ts), `UI_KIT_NOTICE` (kits.ts),
  `PY_BACKEND_DOCSTRING` (render-pydantic's `HEADER`), `PY_BACKEND_HASH_HEADER` (pyproject.toml, alembic.ini).
- `src/shared/assets.ts` (new): `repoAsset(...parts)`, replacing the `__dirname` math in `backend/render.ts`,
  `backend/python/render.ts` (both), `web/render.ts`, `web/kits.ts`, `web/render-stepper.ts`, `web/vendor.ts`.
- Model import moved to `src/model/api-model` and local `ApiModel["resources"][number]` aliases replaced by the
  exported types in: backend render.ts, render-zod, -drizzle, -express, -jobs, -rules, -tests, -tests-rules, -custom,
  build.ts, edit.ts; python names, render, render-custom, -fastapi, -pydantic, -pytest, -rules, -sqlalchemy; web
  render.ts, render-pages.ts, render-stepper.ts, samples.ts. Web's three renderers and `python/names.ts` import
  naming from `src/shared/naming`.
- Tests (new): `src/shared/naming.test.ts`, `src/model/api-model.test.ts`.

**Proof**

- Test command `# fail 0`, no existing test file changed: the whole Test command is left to the conductor's gate.
  The tests of every module changed ran here: `node --test "dist/backend/**/*.test.js" "dist/web/**/*.test.js"
  "dist/http/**/*.test.js" "dist/shared/**/*.test.js" "dist/model/**/*.test.js" dist/render-golden.test.js
  dist/accept-backend.test.js` -> `# tests 604`, `# pass 604`, `# fail 0`. `git status` lists no changed `*.test.ts`.
- `npm run build --silent && node trial/compare-generated.mjs` -> `compare: 103 of 103 cases identical (187 trees)`,
  exit 0 (84 build cases x 2 trees + 19 v2 trees = 187).
- `node trial/compare-generated.mjs --base 8b64587` -> exit 1, last line `compare: 84 of 103 cases differ` (every
  Python case, plus TypeScript cases changed by PR #19/#20/#22).
- `grep -rn 'ApiModel\["resources"\]' src --include=*.ts | grep -v '\.test\.ts'` -> nothing (check block prints
  `none-left`). `grep -rnE "const INT_(MIN|MAX) =" ... | grep -v "^src/shared/"` -> `one-home`.
- Outside `src/shared/`: no reserved-word list (`grep '"instanceof"'` finds only `src/shared/naming.ts`), and
  `__dirname` remains only in `src/http/build.ts` (v2) and `src/gate.ts` (v1), neither a listed renderer.
- Acceptance (`node --test plans/solid-refactor/acceptance/story_1_...test.mjs`): `# pass 7`, `# fail 0` (2 min).
- Edges: `--base nosuchref` and an unknown argument each print one line and exit 1; no `compare-generated-*` folder
  is left in the temp dir afterwards.

**Decisions**

- The base: local `main` here is stale at `2f2d769` while `origin/main` is `0e6b345` (PR #20 and #22), which this
  branch merged in `b7dc906`. `git merge-base HEAD main` therefore gives `2f2d769`, and the comparison charged the
  branch with PR #20/#22 (41 of 103 cases differed before any refactor). The script takes `git merge-base HEAD main`
  and, when `origin/main` is known and its branch point with HEAD descends from that one, uses the later one: main as
  of this branch's last merge of it, which is what map.md's base decision says. `--base` overrides both.
- v2 cases: a spec is a case when `validateApiSpec` accepts it on either side (a throw counts as refusal, since the v1
  specs `examples/library.spec.json` and `broken.spec.json` make it throw); a spec only one side accepts is a
  differing case; a `renderApi` that throws is compared by message.
- `T` counts compared trees: the tree after each of the two runs per build case, and one per v2 case.
- Headers: `render-stepper.ts`'s `(--ui <name>)` notices are wrapped across lines and worded differently, so they stay
  (the ticket allows it); `kits.ts` uses `UI_KIT_NOTICE`. `generatedNotice` builds every variant from one sentence.
- The export-name `RESERVED` set lives beside `exportName` in `src/shared/naming.ts` and names the five hook names
  literally (shared cannot import `src/http/spec.ts`); `naming.test.ts` walks `HOOK_NAMES` so the two cannot drift.
- `render-tests.ts` had a fourth `INT_MIN`/`INT_MAX` copy; it imports the shared one too (same file list in Touches).

**Shortcuts taken**

- The v2 comparison loads both sides' `dist/http/*.js` into the comparing process (`createRequire`), not a child:
  fine while those modules have no import-time side effects; a module that started doing work at import would need
  a child process instead.

**For later tickets**

- Every later ticket's `node trial/compare-generated.mjs` takes about 15 s here. If local `main` is fast-forwarded to
  `origin/main` nothing changes (the same base is chosen).
- The acceptance helpers' `branchPoint()` (`plans/solid-refactor/acceptance/helpers.mjs`) takes `main` first and so
  gets the stale `2f2d769`: acceptance tests that compare against "today" through `baseline()` (stories 2-7) will see
  PR #20/#22's changes as differences until local `main` is updated to `origin/main` (`git fetch . origin/main:main`
  or similar). That is an environment fix for the conductor or user, not a code change; this ticket did not touch it.
- `src/shared/headers.ts` and `src/shared/assets.ts` are ready for the target and web-host tickets (03, 04).
