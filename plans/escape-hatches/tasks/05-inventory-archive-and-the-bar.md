# Give inventory an archive requirement solved in a custom file, and run the bar

Type: task
Status: open
Blocked by: 02, 03, 04
Test first: no
Level: 3
Acceptance: npm run build --silent && node --test plans/escape-hatches/acceptance/story_5_inventory_items_can_be_archived.test.mjs
Touches: targets/inventory/, targets/README.md, trial/accept-ui.mjs

Build spec.md § Story 5 and prove the bar (map.md).

- `targets/inventory/requests.md`: add the requirement in the person's words: an item can be archived; the item
  then says it is archived; an archived item's stock cannot be adjusted (refused as a conflict, 409, quantity
  unchanged). No spec words.
- `targets/inventory/spec.json` (new): `examples/http/inventory.spec.json` plus an immutable boolean field
  `archived` with default `false`, `"hooks": ["beforeUpdate"]` and `"actions": [{ "name": "archive" }]`.
  `targets/inventory/target.json` stays exactly as it is (`spec` is still `examples/http/inventory.spec.json`,
  so accept:backend and `plans/backend-generator/acceptance/story_2_browse_the_sample_targets.test.mjs`, which
  pins both its value and its exact keys `spec` and `acceptance`, are untouched).
- `targets/inventory/custom/src/server/item.custom.ts` (new), laid out as in the app: `archive` sets
  `archived` to true through `ctx.db` and returns the stored row; `beforeUpdate` throws
  `HttpError(409, "the item is archived; its stock cannot be adjusted")` for a counter change on an archived
  row. Nothing else is refused, so the generated tests and `inventory_stock.json` are unaffected.
- `trial/accept-ui.mjs`: in the function that reads `target.json` (search `"spec" must be a repo-relative
  path`), use `targets/<t>/spec.json` instead of target.json's `spec` when that file exists; before generating
  a target, copy `targets/<t>/custom/` (when it exists) into `out/accept-ui/<t>/app/`; update the header
  comment. A target without either file is generated exactly as today.
- `targets/inventory/workflows/inventory_archive.json` (new), written from `requests.md` only: create an item in
  the UI, adjust it, archive it with `inventory_action` (the page shows Archived `Yes`), check over HTTP that
  `archived` is true, adjust in the UI with `expect_error`, `POST /items/<id>/adjust` over HTTP is 409, and
  the quantity is unchanged over HTTP.
- `targets/README.md`: the optional `spec.json` (the UI trial's spec, preferred by accept:ui over target.json's
  `spec`; accept:backend keeps target.json's) and `custom/` in "What a target is", in "target.json" and in "How
  to run them".

## Not in this ticket

- `trial/acceptance/04-inventory.test.mjs` and `trial/tasks/04-inventory.md`: unchanged (accept:backend's 27
  tests and the Phase 4 trial).
- `npm run accept:regen` — built in ticket 03, only run here.
- `targets/inventory/target.json`: unchanged; no new key in target.json, because
  `plans/backend-generator/acceptance/story_2_browse_the_sample_targets.test.mjs` asserts its keys are exactly
  `spec` and `acceptance`. The earlier features' acceptance tests are not edited here; their only change, the
  `.codegen-manifest.json` skip entry, is ticket 03's.

## Done when

- `npm run accept:ui` exits 0 and its last line is `accept:ui: 6 workflows passed, 0 failed, <S> screenshots`.
- `npm run accept:backend` prints `27 passed, 0 failed`.
- `npm run accept:regen` prints a last line starting `accept:regen: ok`.
- The unit tests pass.

```check
# The conductor runs this block before review.
$ npm run accept:ui --silent
prints accept:ui: 6 workflows passed, 0 failed
needs network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
$ npm run accept:backend --silent
prints 27 passed, 0 failed
needs network
$ npm run accept:regen --silent
prints accept:regen: ok
needs network
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
```

## Reference

- spec.md § Story 5, § Goal and the bar, § Decisions (inventory, `archived`)
- `targets/inventory/workflows/inventory_stock.json` (style: UI steps checked over HTTP), `targets/README.md`
- `trial/accept-ui.mjs` (`acceptTarget`)

## Answer
