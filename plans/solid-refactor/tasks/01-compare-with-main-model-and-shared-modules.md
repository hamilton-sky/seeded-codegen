# Add the comparison with main, and move the model and the shared names into their own modules

Type: task
Status: open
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
