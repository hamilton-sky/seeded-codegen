# Add npm run accept:ui with screenshots, and run the bar

Type: task
Status: resolved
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

Work started at `825cb1c5b4961094084c9921f1802db0400ebd10`.

**Built**
- `trial/accept-ui.mjs` (new): targets with `target.json` + `workflows/`, name order or the names given;
  refuses before anything else when `out/stepper-installed.json` exists or `STEPPER_DIR` holds any file of
  `stepper-ext/{poms,stepper}` or `poms/<t>` / `stepper/sites/<t>` of a named target; per target removes and
  recreates `out/accept-ui/<t>/`, generates `app` with `--ui <t>`, runs `node trial/stepper.mjs run app
  targets/<t>/workflows/*.json` against the real `STEPPER_DIR` (its output indented, its logs and CI summaries
  copied to `out/accept-ui/<t>/stepper-run/`), then one more `npm start` and `trial/screenshots.py`. Prints the
  per-target and `accept:ui:` lines; exit 1 on a failed workflow or a missing screenshot. SIGINT/SIGTERM is
  forwarded to `trial/stepper.mjs` (which removes what it installed) and awaited; generation, the app and the
  browser run are killed by process group.
- `trial/screenshots.py` (new): `<appDir> <baseUrl> <outDir>`; validates `ui-pages.json`, creates the samples
  over HTTP parents first (refs filled with the parents' new ids), and per theme and page a fresh browser
  context with `panel-frame-theme` set by an init script; waits for `<html data-theme>` to be that theme and
  for the page's state (`list`: table or empty state; `new`/`edit`: submit; `new-invalid`: submit clicked, an
  `aria-invalid` control or form error shown; `detail`: `<p>-detail`; `delete`: `<p>-delete` clicked,
  `<p>-confirm-delete` shown), then a full-page PNG. Exit 1 naming each page not captured, 2 on bad input.
- `package.json`: the `accept:ui` script only.
- `README.md`: a "v3 UI (`--ui`)" section after the v3 backend one.

**Proof**
- `npm run accept:ui` (real checkout, 3 min 7 s): exit 0; per target `blog: 1 workflows passed, 0 failed,
  22 screenshots`, `books: 1 … 12`, `contacts: 1 … 10`, `inventory: 1 … 12`, `todo: 1 … 12`; last line
  `accept:ui: 5 workflows passed, 0 failed, 68 screenshots`. `trial/stepper.mjs` judged each CI summary
  (every step passed, none failed, healed or skipped).
- `npm run accept:backend`: `27 passed, 0 failed`, exit 0.
- `npm run build --silent && node --test "dist/**/*.test.js"`: `# tests 182`, `# pass 182`, `# fail 0`.
- `node trial/accept-ui.mjs nosuch`: `unknown target: nosuch. Known: blog, books, contacts, inventory, todo`, exit 1.
- `test -z "$(git -C /home/claude/playwright-stepper-framework status --porcelain)" && echo stepper clean`:
  `stepper clean` (before and after both bars); no `out/stepper-installed.json` left.
- Acceptance line (`node --test plans/ui-generator/acceptance/story_5_…test.mjs`): 8 pass, 0 fail, including
  the Ctrl-C and the refuse-to-start tests on a git copy of the checkout.

**Decisions**
- The refusal check lists paths itself rather than calling `trial/stepper.mjs` (whose `install` would write,
  and which cannot know the generated site's files before generation): every `stepper-ext` file plus the two
  site folders a generated site lives in. `trial/stepper.mjs run` still refuses per file at install time.
- A small `startApp` is repeated from `trial/stepper.mjs` (that file is a script with top-level `main`, not a
  module, and is out of scope).
- A fresh browser context per screenshot, so the theme is in localStorage before the page's bootstrap runs;
  the run waits for `data-theme` to match, so a shot never shows the wrong theme silently.
- When `trial/stepper.mjs` exits non-zero without a totals line, or its counts do not add up to the
  workflows given, every workflow it did not report passed counts as failed.

**Shortcuts taken**
- The stepper run's files are copied from `out/stepper-run/` by stem (`NN-<workflow>`); if
  `trial/stepper.mjs` changes its file naming, the copies stop (the run still judges correctly).

**For later tickets / the sign-off**
- The dark screenshots look the same as the light ones: `<html data-theme="dark">` is set (the script waits
  for it), but panel-frame-ui at `e7c7820` ships no dark rules in `styles.css`/`styles/*.css` (`grep dark`
  finds none). That is an upstream look question for the person's sign-off, not a capture fault.
