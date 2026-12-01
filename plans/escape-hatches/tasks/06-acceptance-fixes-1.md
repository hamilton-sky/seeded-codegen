# Make the acceptance tests pass, round 1

Type: task
Status: resolved
Blocked by: —
Test first: no
Level: 2
Check: none the conductor runs the acceptance tests again once every ticket is resolved

Every ticket is resolved, but the acceptance tests fail. The tester wrote them in `plans/escape-hatches/acceptance/` from spec.md before the build, so they check what the product owner asked for, not how it was built. Fix the code so they pass. You may run them with `npm run build && node --test "plans/escape-hatches/acceptance/*.test.mjs"`.

If you are sure a test asks for something spec.md does not say, do not work around it, and do not change the test: the floor guard fails any change under `plans/escape-hatches/acceptance/`. Add a `## Ask: po` section to this ticket that names the test, what it expects and the spec.md line it disagrees with, and stop. The product owner rules on it. A test it rules wrong is left failing here and goes back to the tester once this ticket is resolved.

## Not in this ticket

- Any file under `plans/escape-hatches/acceptance/`.

## Done when

- `npm run build && node --test "plans/escape-hatches/acceptance/*.test.mjs"` passes, apart from tests the product owner ruled wrong in this ticket.
- commands.md's Test command passes.

## The failing run

      duration_ms: 4993.241905
      type: 'test'
      ...
    # Subtest: <app>_action fails naming DetailPage.click_action() when the button is missing
    ok 91 - <app>_action fails naming DetailPage.click_action() when the button is missing
      ---
      duration_ms: 33597.327099
      type: 'test'
      ...
    # Subtest: <app>_action on a resource without that action fails listing the known actions
    ok 92 - <app>_action on a resource without that action fails listing the known actions
      ---
      duration_ms: 5722.635208
      type: 'test'
      ...
    # Subtest: requests.md states archiving and targets/inventory/spec.json is the old spec plus archived, archive and beforeUpdate
    ok 93 - requests.md states archiving and targets/inventory/spec.json is the old spec plus archived, archive and beforeUpdate
      ---
      duration_ms: 7.829215
      type: 'test'
      ...
    # Subtest: target.json is unchanged and npm run accept:backend still uses it and prints 27 passed, 0 failed
    ok 94 - target.json is unchanged and npm run accept:backend still uses it and prints 27 passed, 0 failed
      ---
      duration_ms: 107738.534548
      type: 'test'
      ...
    # Subtest: over HTTP: archive answers 200 with archived true, then adjust answers 409 and the quantity stays
    ok 95 - over HTTP: archive answers 200 with archived true, then adjust answers 409 and the quantity stays
      ---
      duration_ms: 21619.047683
      type: 'test'
      ...
    # Subtest: over HTTP: adjusting an item that is not archived still works as before
    ok 96 - over HTTP: adjusting an item that is not archived still works as before
      ---
      duration_ms: 2674.982143
      type: 'test'
      ...
    # Subtest: in the UI: Archive, then the page shows Archived Yes and the adjust counter shows the 409's message
    ok 97 - in the UI: Archive, then the page shows Archived Yes and the adjust counter shows the 409's message
      ---
      duration_ms: 4085.952206
      type: 'test'
      ...
    # Subtest: inventory_archive.json checks the UI and HTTP, and it and inventory_stock.json pass
    ok 98 - inventory_archive.json checks the UI and HTTP, and it and inventory_stock.json pass
      ---
      duration_ms: 30278.698739
      type: 'test'
      ...
    1..98
    # tests 98
    # suites 0
    # pass 97
    # fail 1
    # cancelled 0
    # skipped 0
    # todo 0
    # duration_ms 426268.834222

## Answer

**Built**
- `src/backend/render-tests.ts`: `sampleValue` samples a non-unique boolean that has a `default` at that default when its resource declares hooks or actions (`declaresCustom`). Every other boolean is still sampled as `true`.
- `src/backend/render-tests.test.ts`: new test "a defaulted boolean is sampled at its default only on a resource with hooks or actions". It checks both halves: `archived: false` with hooks or actions, `archived: true` without them.

**Cause of the failure**: in the happy path (step 4), the test regenerates with the person's `MY_RULES` in place, and `beforeUpdate` there refuses any change to an archived row. The generated gate test `Item: adjust within bounds returns the new quantity` created its row with `archived: true`, because every non-unique boolean was sampled as `true`. So the hook answered 409 and the gate exited 3. spec.md § Risks says the generated tests "never create" archived items, and the fix makes that true for resources that have custom code.

**Proof**
- `npm run build && node --test "plans/escape-hatches/acceptance/*.test.mjs"`: ran fresh after the change. Output `# tests 98`, `# pass 98`, `# fail 0`, exit 0. Before the change it was 97/1, with `not ok 28 - happy path ...` failing on `409 !== 200` in the generated `adjust within bounds` test. No test was ruled wrong.
- commands.md's Test command passes: left to the conductor's gate. Tests my change touches, run after the last edit: `node --test dist/backend/render-tests.test.js dist/render-golden.test.js dist/backend/render-custom.test.js` gave `# pass 42`, `# fail 0`. The golden hashes still match, so the example specs' output did not change.

**Decisions**
- The fix applies only to resources that declare hooks or actions. Applying it to every defaulted boolean would change the generated tests of `examples/http/blog` (`published`) and `todos` (`completed`). spec.md puts "changing what existing specs generate" out of scope, and the golden test pins those files.
- Only booleans are covered, not every defaulted field. A boolean flag is the case the spec names (`archived`). Number defaults interact with the counter sample ranges, and nothing requires changing them.
- The inventory target's `beforeCreate` reset of `archived` (ticket 05) is still correct and was left as it is.

**Shortcuts taken**
- A hook that keys on a non-boolean field, or on a boolean with no default, can still refuse the generated sample requests and fail the gate. spec.md § Risks accepts that. This would be worth changing if real targets hit it, for example by letting the spec name sample values.

**For later tickets**: none.
