# Prove the bar end to end and update the architecture module map

Type: task
Status: open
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
