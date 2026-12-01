# Validate and read the book through the stepper's own CLI, and refuse an invalid workflow in `run`

Type: task
Status: open
Blocked by: 01
Test first: yes
Level: 3
Acceptance: npm run build --silent && node --test plans/trial-run-2/acceptance/story_2_workflows_run_and_validate_on_the_new_stepper_main.test.mjs
Touches: src/web/stepper-tools.ts, src/web/stepper-tools.test.ts, trial/stepper.mjs, src/stepper-mjs.test.ts, src/fixtures/bad-param.workflow.json

This ticket builds the second half of spec.md § Story 2 and completes it: validate and book with the
stepper's own CLI, and `run` refusing a workflow that does not validate. It uses the layout and the
typed site params of ticket 01. Level 3: it copies another checkout, installs into it and removes it.

1. **`src/web/stepper-tools.ts`** (new): `validateWorkflows` and `readBook`, as spec.md § Interfaces
   describes.
   - Each works in a fresh `mkdtemp` copy of `STEPPER_DIR` (without `.git`, `__pycache__` and
     `stepper/reports`) with the site's `poms/` and `stepper/` copied in, and removes the copy in every
     case.
   - Each runs `STEPPER_PYTHON stepper/main.py validate --json <abs paths>` or `book <chapter>` there.
     `validate --json` prints a single report for one path and a map keyed by path for several; handle
     both.
   - A run that could not start, or output that is not JSON, throws `StepperUnavailable`, naming the
     command and its last output lines.
   - `src/web/stepper-tools.test.ts` (new), with a fake Python and a fake checkout: valid and invalid
     reports; one path and several; non-JSON output; the temp copy gone afterwards, after a failure too.
2. **`trial/stepper.mjs`:**
   - Add the subcommands `validate` and `book` (`--site <dir>` or `--spec <spec.json> --name <name>`).
     `--spec` renders the site with the compiled `buildApiModel`/`renderWeb`, as `renderReference()` in
     `trial/phase4/judge.mjs` does. Output and exit codes are in spec.md § Interfaces.
   - `run` validates every workflow in the target after `install()` and before the first `startApp()`,
     and refuses as § Interfaces says, removing what it installed.
   - `judge()`'s failure line names `step <i> of <n> "<description>"`, with `<n>` from the workflow file.
   - Update the header comment, and say there that `check` fails `test_layout_pinned.py` on the new main
     and is unused.
   - `src/stepper-mjs.test.ts` gets cases with a fake Python (no real stepper) for: `validate`'s output
     and exits (0, 1, and 2 on non-JSON output); `run` refusing an invalid workflow before any app starts,
     with nothing left installed; `book` output; the new failure line.
3. **`src/fixtures/bad-param.workflow.json`** (new): one `hooks_create` step against the site of
   `src/fixtures/hooks.spec.json`, with `store_ide_as` where `store_id_as` belongs. It proves the real
   validator's `unknown_param` end to end.

## Not in this ticket

- Moving the checkout, the CI pin, the typed params and the `HTTP_DOMAIN` path: ticket 01.
- Using `validateWorkflows` and `readBook` for spec `checks` and the seeded prompt: ticket 04.
- The driver's `--validate`: ticket 05.

## Done when

- The unit tests pass, the new stepper-tools and stepper.mjs cases included.
- `node trial/stepper.mjs validate --spec targets/inventory/spec.json --name inventory` with the two
  inventory workflows prints `2 valid, 0 invalid` on the new main.
- `node trial/stepper.mjs validate --spec src/fixtures/hooks.spec.json --name hooks src/fixtures/bad-param.workflow.json`
  prints `unknown_param` and exits 1 on the new main.
- `node trial/stepper.mjs book --spec targets/inventory/spec.json --name inventory site/inventory` prints
  the site's chapter, which names `inventory_create`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node trial/stepper.mjs validate --spec targets/inventory/spec.json --name inventory targets/inventory/workflows/inventory_archive.json targets/inventory/workflows/inventory_stock.json
prints 2 valid, 0 invalid
needs the stepper checkout on main 491814f or later and /home/claude/.stepper-venv
$ npm run build --silent && node trial/stepper.mjs validate --spec src/fixtures/hooks.spec.json --name hooks src/fixtures/bad-param.workflow.json
exit 1
prints unknown_param
needs the stepper checkout on main 491814f or later and /home/claude/.stepper-venv
$ npm run build --silent && node trial/stepper.mjs book --spec targets/inventory/spec.json --name inventory site/inventory
prints inventory_create
needs the stepper checkout on main 491814f or later and /home/claude/.stepper-venv
```

## Reference

- spec.md § Story 2, § Interfaces (`trial/stepper.mjs`, the new `src/web/stepper-tools.ts`), § Decisions
  (where validate and book run)
- map.md § Decisions so far (`validate --json`, `book`, the book's chapters)
- Stepper origin/main, read-only, in the stepper checkout: stepper/cli.py (`_validate_json`,
  `cmd_book`), stepper/book/__init__.py
- `trial/phase4/judge.mjs` `renderReference()` (read-only here)

## Answer
