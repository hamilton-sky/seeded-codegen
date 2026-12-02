# Prove the bar end to end and update the architecture module map

Type: task
Status: resolved
Blocked by: 01, 03, 04, 05
Test first: no
Level: 1
Builder: docs
Touches: docs/architecture.md

The acceptance ticket. It updates the one document the brief allows here, then runs map.md's bar end to end and
fixes nothing in code: a failure means an earlier ticket is not done, and goes back to it.

`docs/architecture.md`: only its module map table (the brief allows nothing else here) changes. Each row below is
new in this feature (earlier tickets created the files):

- new rows: `src/model/api-model.ts` (`buildApiModel`, the model types), `src/model/features.ts`, `src/shared/`
- new rows: `src/backend/target.ts`, `src/backend/targets.ts` (the registry, one line per backend)
- new rows: `src/backend/typescript-target.ts`, `src/backend/python/target.ts`, `src/backend/pipeline.ts`
- new rows: `src/web/host.ts`, `src/web/packages.ts`, the two web hosts, `src/http/ui-options.ts`, the validator files
- changed rows (nothing new): `src/http/generate.ts` (now only the v2 renderer), `build.ts` (the thin CLI),
  `src/web/render.ts` (`renderUi`; `renderWeb` stays here or moves to the TypeScript target, as ticket 07 settled), `src/http/spec.ts` (`HOUSE_VALIDATORS`,
  `HOUSE_SPEC_JSON_SCHEMA`)

Keep the page's own style; the rest of the docs rewrite is a later step, not this ticket.

## Not in this ticket

- The rest of `docs/architecture.md` (the stage table under "The pipeline", the mermaid diagram, the Python
  backend section), README.md, `docs/guide.md` and the other docs: the docs step after this merges (map.md, Open
  questions, lists the stage table as its follow-up).
- Any code change: tickets 01, 03, 04 and 05.

## Done when

- The commands.md Test command prints `# fail 0`. (CI's v1 generator gate, `node dist/gate.js 1000`, runs in CI's
  unit job, not here: it deletes `out/` and `out-js/` first, and no ticket touches v1.)
- `node trial/compare-generated.mjs` prints `cases identical` and exits 0.
- `accept:backend`, `accept:backend:python`, `accept:ui`, `accept:ui:python`, `accept:regen` and
  `accept:regen:python` pass (each exits 0; the layout check runs inside the accept scripts), and the helpdesk
  example builds with `--ui` as CI's step does.
- `docs/architecture.md` names `src/model/`, `src/shared/`, `src/backend/targets.ts` (new) and `src/backend/pipeline.ts`.
- CI is green on the pull request, both backends' legs included (the reviewer reads the PR's checks page).

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node trial/compare-generated.mjs
exit 0
prints cases identical
$ sh -c 'for p in src/model/ src/shared/ src/backend/targets.ts src/backend/pipeline.ts; do grep -q "$p" docs/architecture.md || exit 1; done; echo map-updated'
prints map-updated
$ npm run accept:backend --silent
exit 0
prints passed, 0 failed
needs the network (npm install)
$ npm run accept:backend:python --silent
exit 0
prints passed, 0 failed
needs the network (pip install) and python3.13
$ npm run accept:regen --silent
prints accept:regen: ok
needs the network (npm install)
$ npm run accept:regen:python --silent
prints accept:regen: ok
needs the network (pip install, npm install) and python3.13
$ npm run accept:ui --silent
exit 0
prints accept:ui:
needs the network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
$ npm run accept:ui:python --silent
exit 0
prints accept:ui:
needs the network, python3.13, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
$ sh -c 'd=$(mktemp -d) && node dist/backend/build.js examples/business/helpdesk.spec.json "$d/app" --ui helpdesk; s=$?; rm -rf "$d"; exit $s'
exit 0
prints ok:
needs the network (npm install)
```

## Reference

- map.md § Destination (the bar), spec.md § Goal and the bar
- .github/workflows/ci.yml (what CI runs: the unit job, the gate, the three accept matrices, the helpdesk build)
- docs/architecture.md § Module map

## Answer

Work started at `ade62a1400c8858506fe6118ba3919c9a861454f`. No code changed.

**Built**

- `docs/architecture.md`, the module map table only. New rows: `src/model/api-model.ts`, `src/model/features.ts`,
  `src/shared/`, `src/http/validate-fields.ts` / `validate-hooks.ts` / `validate-checks.ts` (one row),
  `src/http/ui-options.ts`, `src/http/house-schema.ts`, `src/backend/build.ts`, `src/backend/pipeline.ts`,
  `src/backend/target.ts`, `src/backend/targets.ts`, the two targets (one row), the two web hosts (one row),
  `src/web/host.ts`, `src/web/packages.ts`. Changed rows: `src/http/spec.ts` (`HOUSE_SPEC_JSON_SCHEMA`,
  `HOUSE_VALIDATORS`), `src/http/generate.ts` (only the v2 renderer, re-exports `buildApiModel`), `src/web/render.ts`
  (`renderUi`; `renderWeb` the thin wrapper, as 07 settled), `src/web/kits.ts`/`themes.ts` (re-export the UI options,
  as 05 asked). Every name in the rows was checked against `grep '^export'` of its file.

**Proof**

- Test command `# fail 0`: left to the conductor's gate (this ticket changes no code and no test).
- `npm run build --silent && node trial/compare-generated.mjs` -> `compare: 103 of 103 cases identical (187 trees)`,
  exit 0. Base `0e6b345` (`git merge-base HEAD main`; local `main` = `origin/main` = `14bc403`).
- `npm run accept:backend --silent` -> `66 passed, 0 failed`, exit 0. `npm run accept:backend:python --silent` ->
  `66 passed, 0 failed`, exit 0. `npm run accept:regen --silent` -> `accept:regen: ok — custom edit kept, 8 generated
  files changed, ...`, exit 0. `npm run accept:regen:python --silent` -> `accept:regen: ok — custom edit kept, 10
  generated files changed, ...`, exit 0. `npm run accept:ui --silent` -> `accept:ui: 9 workflows passed, 0 failed, 136
  screenshots`, exit 0. `npm run accept:ui:python --silent` -> the same line, exit 0. The helpdesk build (the check
  block's `sh -c`) -> `ok: 2 resources, UI "helpdesk" built, strict tsc clean (server and web), generated tests
  passed`, exit 0. CI's Python-leg extra step also passes locally: `python-runtime` pytest with the todo app's venv ->
  `40 passed`. The stepper checkout's `git status` is clean afterwards.
- The map grep (check block) -> `map-updated`, exit 0.
- CI green on the PR: **not provable by the builder.** There is no PR for `feature/solid-refactor` (`gh api
  repos/.../pulls?head=...` returns none) and no Actions run on the branch; ci.yml runs on `pull_request` and on pushes
  to `main` only, and this session was told not to push. Every CI job's command except `node dist/gate.js 1000` (out
  of this ticket, per Done when) and the unit job's Test command (the conductor's gate) passed here, above. The PR has
  to be opened by the conductor or the user; the reviewer reads its checks page, as the bullet says.

**Decisions**

- `src/backend/build.ts` had no row (only the v2 `src/http/build.ts` did); the ticket lists it as a changed row, so it
  gets one, as the thin CLI.
- Rows are grouped by folder in the table's existing order (model and shared first, then http, backend, web), the
  three validator files and the two targets and two hosts each sharing one row, as the table already does for
  `regen.ts`, `layout.ts`, `check-layout.ts`.
- The rest of the page (the stage table, which still names `generate.ts (buildApiModel)` and `kits.ts
  (uiOptionErrors)`, the mermaid diagram, the Python backend section, the "Keep this page current" note) is untouched,
  as Not in this ticket says.

**Shortcuts taken**

- none

**For later tickets**

- The docs step after this merges: the stage table under "The pipeline" still points stage 2 at `src/web/kits.ts
  (uiOptionErrors)` and stage 3 at `src/http/generate.ts (buildApiModel)`; the module map now has their real homes
  (`src/http/ui-options.ts`, `src/model/api-model.ts`). The Python renderers (`src/backend/python/render*.ts`) still have
  no rows in the module map; only `python/target.ts` and `python/web-host.ts` do.
- The conductor: open the PR (nothing here pushed) so the last Done when bullet can be read.
