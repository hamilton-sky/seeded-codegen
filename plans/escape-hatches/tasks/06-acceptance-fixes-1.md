# Make the acceptance tests pass, round 1

Type: task
Status: open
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
