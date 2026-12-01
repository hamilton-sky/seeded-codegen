# Make the acceptance tests pass, round 1

Type: task
Status: open
Blocked by: —
Test first: no
Level: 2
Check: none the conductor runs the acceptance tests again once every ticket is resolved

Every ticket is resolved, but the acceptance tests fail. The tester wrote them in `plans/ui-generator/acceptance/` from spec.md before the build, so they check what the product owner asked for, not how it was built. Fix the code so they pass. You may run them with `npm run build && node --test "plans/ui-generator/acceptance/*.test.mjs"`.

If you are sure a test asks for something spec.md does not say, do not work around it, and do not change the test: the floor guard fails any change under `plans/ui-generator/acceptance/`. Add a `## Ask: po` section to this ticket that names the test, what it expects and the spec.md line it disagrees with, and stop. The product owner rules on it. A test it rules wrong is left failing here and goes back to the tester once this ticket is resolved.

## Not in this ticket

- Any file under `plans/ui-generator/acceptance/`.

## Done when

- `npm run build && node --test "plans/ui-generator/acceptance/*.test.mjs"` passes, apart from tests the product owner ruled wrong in this ticket.
- commands.md's Test command passes.

## The failing run

      duration_ms: 74939.450974
      type: 'test'
      ...
    # Subtest: accept-ui saves a PNG for every page in ui-pages.json, in light and dark
    ok 88 - accept-ui saves a PNG for every page in ui-pages.json, in light and dark
      ---
      duration_ms: 0.923363
      type: 'test'
      ...
    # Subtest: after accept-ui ends, git status of STEPPER_DIR is as before it started
    ok 89 - after accept-ui ends, git status of STEPPER_DIR is as before it started
      ---
      duration_ms: 0.208571
      type: 'test'
      ...
    # Subtest: after Ctrl-C, git status of STEPPER_DIR is as before it started
    ok 90 - after Ctrl-C, git status of STEPPER_DIR is as before it started
      ---
      duration_ms: 20415.978973
      type: 'test'
      ...
    # Subtest: accept-ui refuses to start when a path it would install already exists in STEPPER_DIR
    ok 91 - accept-ui refuses to start when a path it would install already exists in STEPPER_DIR
      ---
      duration_ms: 389.216542
      type: 'test'
      ...
    # Subtest: node trial/accept-ui.mjs <target> runs only the named targets
    ok 92 - node trial/accept-ui.mjs <target> runs only the named targets
      ---
      duration_ms: 0.46835
      type: 'test'
      ...
    # Subtest: an unknown target name exits 1 and lists the known ones
    ok 93 - an unknown target name exits 1 and lists the known ones
      ---
      duration_ms: 35.87375
      type: 'test'
      ...
    # Subtest: with the UI generator in place, npm run accept:backend prints "27 passed, 0 failed" and exits 0
    ok 94 - with the UI generator in place, npm run accept:backend prints "27 passed, 0 failed" and exits 0
      ---
      duration_ms: 96286.359137
      type: 'test'
      ...
    # Subtest: without --ui the CLI writes the same files as Phase 1: no src/web/, no vendor/, no stepper-site/
    ok 95 - without --ui the CLI writes the same files as Phase 1: no src/web/, no vendor/, no stepper-site/
      ---
      duration_ms: 10692.787162
      type: 'test'
      ...
    1..95
    # tests 95
    # suites 0
    # pass 94
    # fail 1
    # cancelled 0
    # skipped 0
    # todo 0
    # duration_ms 485390.74293

## Answer
