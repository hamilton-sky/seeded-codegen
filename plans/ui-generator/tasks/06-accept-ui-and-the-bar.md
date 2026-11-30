# Add npm run accept:ui with screenshots, and run the bar

Type: task
Status: open
Blocked by: 01, 02, 03, 04, 05
Test first: no
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/ui-generator/acceptance/story_5_judge_all_five_targets_in_one_command.test.mjs
Touches: trial/accept-ui.mjs, trial/screenshots.py, package.json, README.md
Floor: allow config

Phase 2's done-when in one command (spec.md § Story 5), then the whole bar. This is also the plan's
acceptance ticket. Level 3: it installs into and removes from the user's stepper checkout. `Floor: allow
config` because adding the `accept:ui` script edits `package.json`; only that `scripts` entry may change.

- `trial/accept-ui.mjs` (new), in the style of `trial/accept-backend.mjs`: targets are `targets/*/` with a
  `target.json` and a `workflows/` folder, in name order, or the names given (an unknown name exits 1 and
  lists the known ones). Before anything else, refuse to start when `STEPPER_DIR` already holds any path it
  would install (through `trial/stepper.mjs`, new in ticket 03). For each target: remove and recreate `out/accept-ui/<t>/`;
  run `node dist/backend/build.js <spec> out/accept-ui/<t>/app --ui <t>` (a failed generation counts every
  workflow of the target as failed); `node trial/stepper.mjs run out/accept-ui/<t>/app
  targets/<t>/workflows/*.json` against the real `STEPPER_DIR` (no `--sandbox`, as the brief asks); then
  start the app once more and run the new `trial/screenshots.py`. Print `<t>: <W> workflows passed, <F> failed, <S>
  screenshots` and last `accept:ui: <W> workflows passed, <F> failed, <S> screenshots`; exit 1 when any
  workflow failed or any expected screenshot is missing.
- `trial/screenshots.py` (new; run with `STEPPER_PYTHON`, playwright from the venv, `BROWSER_EXECUTABLE_PATH`):
  reads `<app>/ui-pages.json`, creates the sample rows over HTTP (parents first, filling `refs` with the
  parents' new ids), then for each page and each theme (`light`, `dark`, set through localStorage
  `panel-frame-theme` before the page loads) saves a full-page PNG to
  `out/screenshots/<t>/<resource-path>-<page>-<theme>.png` (`new-invalid`: the new form after submitting
  it empty; `delete`: the detail page with the ConfirmDialog open). Remove `out/screenshots/<t>/` first.
  Exits non-zero naming any page it could not capture.
- `package.json`: add `"accept:ui": "npm run build && node trial/accept-ui.mjs"`.
- `README.md`: a short "v3 UI (`--ui`)" section after the v3 backend one: the flag, what the app serves on
  one port, `npm run accept:ui` with `STEPPER_DIR`, `STEPPER_PYTHON`, `BROWSER_EXECUTABLE_PATH`, and where the
  screenshots go (for a person's sign-off on the look).
- Then run the bar and record it in the Answer: `npm run accept:ui`, `npm run accept:backend`, the unit
  tests, and `git -C $STEPPER_DIR status --porcelain` empty afterwards. A failure that traces back to an
  earlier ticket's files is a finding for that ticket, not a fix here.

## Not in this ticket

- Changes to the generator, the runtime, the http domain or `trial/stepper.mjs` (new in 03) — tickets 01 to 04.
- Changes to the workflows — ticket 05.
- A person's sign-off on the look — after this feature, from `out/screenshots/`.

## Done when

- `npm run accept:ui` exits 0 and its last line reads `accept:ui: <W> workflows passed, 0 failed, <S> screenshots` (all five
  targets, every workflow passed with every step acted, every screenshot present).
- `npm run accept:backend` prints `27 passed, 0 failed`.
- The unit tests pass.
- `node trial/accept-ui.mjs nosuch` exits 1 and names the known targets.
- The stepper checkout is as it was: `git -C /home/claude/playwright-stepper-framework status --porcelain`
  prints nothing.

```check
# The conductor runs this block before review.
$ npm run accept:ui
prints workflows passed, 0 failed,
needs network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
$ npm run accept:backend
prints 27 passed, 0 failed
needs network
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ node trial/accept-ui.mjs nosuch
exit nonzero
prints todo
$ test -z "$(git -C /home/claude/playwright-stepper-framework status --porcelain)" && echo stepper clean
prints stepper clean
needs the stepper checkout
```

## Reference

- spec.md § Goal and the bar, § Story 5, § Story 6, § Interfaces (accept script, `ui-pages.json`)
- `trial/accept-backend.mjs` (shape, output, exit codes), `trial/stepper.mjs` (new in ticket 03)
- `targets/*/target.json`, `targets/*/workflows/` (ticket 05)

## Answer
