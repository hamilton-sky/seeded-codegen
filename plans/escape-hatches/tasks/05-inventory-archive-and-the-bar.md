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

## Attempt note

Work started at `e2f95f0b44b956534c4836b4597f6b250c0faaa7`. Committed so far, exactly as the ticket prescribes:
`targets/inventory/spec.json` (the old spec plus immutable boolean `archived` default `false`,
`"hooks": ["beforeUpdate"]`, `"actions": [{ "name": "archive" }]`) and
`targets/inventory/custom/src/server/item.custom.ts` (`archive` sets `archived` true through `ctx.db` and
returns the stored row; `beforeUpdate` throws `HttpError(409, "the item is archived; its stock cannot be
adjusted")` for a counter change on an archived row, nothing else). Not started: `requests.md`,
`trial/accept-ui.mjs`, `inventory_archive.json`, `targets/README.md`.

**Blocked: the generated tests create archived items, so the gate fails (exit 3).** The ticket and spec.md
§ Risks assume "the inventory hook refuses only counters on archived items, which the generated tests never
create". That is false: `src/backend/render-tests.ts` `sampleValue` gives every non-unique boolean the sample
`true`, so the generated `inputItem()` is `{ sku, name, quantity: 0, archived: true }` and every item the
generated tests make is archived. Reproduce:
`mkdir -p out/check-eh-05/app && cp -r targets/inventory/custom/. out/check-eh-05/app/ && node dist/backend/build.js targets/inventory/spec.json out/check-eh-05/app --ui inventory`
-> exit 3, `GATE FAILED (generated tests)`, `# pass 71`, `# fail 1`:
`not ok 17 - Item: adjust within bounds returns the new quantity` with
`{"error":"the item is archived; its stock cannot be adjusted"}` (409, expected 200). accept:ui would then count
both inventory workflows as failed (a failed generation fails every workflow of the target).

Checked (scratchpad only, nothing committed): the same spec with `"hooks": ["beforeCreate", "beforeUpdate"]`
and a custom `beforeCreate` returning `{ ...input, archived: false }` gates clean
(`ok: 1 resources, UI "inventory" built, strict tsc clean (server and web), generated tests passed`). No
generated test compares the created row with its input, so overriding the sample breaks nothing there.

## Ask: architect

The ticket's design cannot pass the gate as written (see the Attempt note), and each way out changes something
the ticket or spec.md fixes. Which one?

1. **Add a `beforeCreate` hook** to `targets/inventory/spec.json` (`"hooks": ["beforeCreate", "beforeUpdate"]`)
   whose custom handler forces `archived: false` on create, so an item can only become archived through the
   `archive` action (matches spec.md § Decisions: "`archived` ... set by the `archive` handler through
   `ctx.db`"). Inside `Touches:`; proven to gate clean. Cost: the ticket's `"hooks": ["beforeUpdate"]` and Story
   5's "a `beforeUpdate` hook" become two hooks (the story 5 acceptance test only checks `includes('beforeUpdate')`),
   and a client sending `archived: true` on create is silently ignored rather than refused (a refusing
   `beforeCreate` would fail the generated `makeItem`, which expects 201).
2. **Change the generated test sample** in `src/backend/render-tests.ts` so a boolean with a `default` samples
   its default (or `false`). Fixes the root assumption for any custom rule keyed on a boolean, but is outside
   `Touches:`, changes generated tests for every example spec with a defaulted boolean (golden hashes in
   `src/render-golden.test.json` move, which ticket 02/Story 1's byte-identical rule forbids), so it needs a
   new ticket and a spec change.
3. **Keep `beforeCreate` out and make `beforeUpdate` refuse less** — no variant works: the hook only sees the
   row, and a sample-created row is indistinguishable from an archived one.

Recommendation: option 1 (smallest, inside the footprint, consistent with the `archived` decision); spec.md
§ Risks' sentence about the generated tests should be corrected either way.

## Consulted (architect)

**Question:**

The ticket's design cannot pass the gate as written (see the Attempt note), and each way out changes something
the ticket or spec.md fixes. Which one?

1. **Add a `beforeCreate` hook** to `targets/inventory/spec.json` (`"hooks": ["beforeCreate", "beforeUpdate"]`)
   whose custom handler forces `archived: false` on create, so an item can only become archived through the
   `archive` action (matches spec.md § Decisions: "`archived` ... set by the `archive` handler through
   `ctx.db`"). Inside `Touches:`; proven to gate clean. Cost: the ticket's `"hooks": ["beforeUpdate"]` and Story
   5's "a `beforeUpdate` hook" become two hooks (the story 5 acceptance test only checks `includes('beforeUpdate')`),
   and a client sending `archived: true` on create is silently ignored rather than refused (a refusing
   `beforeCreate` would fail the generated `makeItem`, which expects 201).
2. **Change the generated test sample** in `src/backend/render-tests.ts` so a boolean with a `default` samples
   its default (or `false`). Fixes the root assumption for any custom rule keyed on a boolean, but is outside
   `Touches:`, changes generated tests for every example spec with a defaulted boolean (golden hashes in
   `src/render-golden.test.json` move, which ticket 02/Story 1's byte-identical rule forbids), so it needs a
   new ticket and a spec change.
3. **Keep `beforeCreate` out and make `beforeUpdate` refuse less** — no variant works: the hook only sees the
   row, and a sample-created row is indistinguishable from an archived one.

Recommendation: option 1 (smallest, inside the footprint, consistent with the `archived` decision); spec.md
§ Risks' sentence about the generated tests should be corrected either way.

**Answer:**

Go with option 1. In `targets/inventory/spec.json`, set `"hooks": ["beforeCreate", "beforeUpdate"]`. In `targets/inventory/custom/src/server/item.custom.ts`, add a `beforeCreate` that returns `{ ...input, archived: false }`. Its comment should say that `archived` is only ever set by the `archive` action, so a client value on create is ignored. Leave `beforeUpdate` and `archive` as they are.

Then finish the rest of the ticket as planned: `requests.md`, `trial/accept-ui.mjs`, `inventory_archive.json` and `targets/README.md`. None of these may assert that a client's `archived: true` on create is refused.

Do not touch `src/backend/render-tests.ts` or the golden hashes, because option 2 is out of this ticket.

The ticket says `"hooks": ["beforeUpdate"]` and spec.md § Risks says the generated tests never create archived items. Both are wrong. `spec.md` is outside `Touches:`, so don't edit it. Write a short deviation note in the ticket. Add an entry to `plans/escape-hatches/followups.md` covering two things:
- The § Risks sentence needs correcting: the generated tests sample a non-unique boolean as `true`, so the inventory spec needs a `beforeCreate` that resets `archived`.
- There is a possible later ticket to make a defaulted boolean sample its default.
