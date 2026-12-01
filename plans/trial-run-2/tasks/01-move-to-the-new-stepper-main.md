# Move the checkout, the CI pin and the generated site to the new stepper main

Type: task
Status: resolved
Blocked by: —
Test first: yes
Level: 3
Floor: allow config (only `.github/workflows/ci.yml`: the accept:ui job's stepper pin and its comment; the brief's "Also decided" line, 2026-12-01)
Touches: .github/workflows/ci.yml, trial/stepper.mjs, trial/accept-ui.mjs, src/web/stepper-site/resource_actions.py, src/web/stepper-site.test.ts, src/render-golden.test.json, targets/todo/workflows/, targets/books/workflows/, targets/contacts/workflows/, targets/inventory/workflows/, targets/blog/workflows/, src/fixtures/hooks-action.workflow.json, src/stepper-mjs.test.ts, src/phase4-judge.test.ts, src/phase4-driver.test.ts, README.md, targets/README.md, docs/PLAN-house-stack.md

This ticket builds the first half of spec.md § Story 2: everything the trial needs to keep running on the
new stepper main, with no new subcommand. Level 3: it moves CI's pin and changes the refusal in
`trial/stepper.mjs`, which installs files into another checkout and removes them again.

1. **Move the checkout.** Run `git -C /home/claude/playwright-stepper-framework fetch` and then
   `git -C /home/claude/playwright-stepper-framework merge --ff-only origin/main` (44b0d51 or later, and
   at least 491814f). Check first that `git status --porcelain` is empty and that no
   out/stepper-installed.json exists. If the merge is not a fast-forward, stop and ask. Write the commit
   in the Answer.
2. **The CI pin.** In `.github/workflows/ci.yml`, the accept:ui job checks out the stepper at
   `0238d32d7dc1da0e97ebbba2dc1d06f7216c8948`. Move that `ref` to the full sha of the commit the local
   checkout now sits on, and replace the comment "pinned to 0238d32 ... Move the pin when the harness is
   migrated" with one naming the new commit and why it is pinned. Nothing else in ci.yml assumes the old
   layout: `requirements.txt` is unchanged between 0238d32 and 44b0d51, and the new main needs Python
   3.10 or later, while CI uses 3.11. Re-check both, and change nothing else in the file.
3. **The generated site.** In `src/web/stepper-site/resource_actions.py`:
   - import `PageModule` and `GlueAction` from `stepper.engine.glue.*`;
   - set `action_prefix = "__app__"` instead of `site`;
   - give every action class `params = (...)` of `stepper.engine.params.Param`, exactly the `extra` keys
     its `_execute` reads, with the stepper's types: `resource` text, required; `values`, `filters`
     object; `page`, `amount` int; `id` text; `store_id_as` context_key; `action` text; `expect_error`
     json (true or text). Read the code for each class rather than this list.
   - In `src/web/stepper-site.test.ts`, add a test that parses the template and fails when an action
     reads an `extra` key it does not declare, or declares one it never reads.
   - Update the five `resource_actions.py` hashes in `src/render-golden.test.json`. Nothing else in it may
     move.
4. **The new layout.**
   - `trial/stepper.mjs`: `HTTP_DOMAIN` becomes `stepper/domains/http/register.py` (the new main's path,
     in the stepper checkout), and the refusal says to update the checkout to main 491814f or later. Do
     the same in `trial/accept-ui.mjs` `refuseIfOccupied()`.
   - Remove the top-level `"domain"` key from every `targets/*/workflows/*.json` and from
     `src/fixtures/hooks-action.workflow.json`. Change nothing else in them.
   - The fake checkouts in `src/stepper-mjs.test.ts`, `src/phase4-judge.test.ts` and
     `src/phase4-driver.test.ts` move to `stepper/domains/http/`, and `src/stepper-mjs.test.ts` gets a case
     for the refusal of an old-layout checkout (exit 2, nothing installed, the message names 491814f).
     These use a fake Python and a fake checkout only: CI's unit job has no stepper and no Python
     packages.
   - Fix the stale stepper paths in `README.md` (UI section, and the CI section's sentence that `accept:ui` is pinned to `0238d32`), `targets/README.md` ("installs ... the
     `http` domain") and `docs/PLAN-house-stack.md` (`stepper/sites/db/`).

## Not in this ticket

- `trial/stepper.mjs validate`, `book`, the validation inside `run`, the new failure line and
  the new `src/web/stepper-tools.ts`: ticket 02.
- The driver's pre-spend validation and `--validate`: ticket 05.
- Any change to the requests, the acceptance files or the UI contract: ticket 03.

## Done when

- The stepper checkout is on main 491814f or later, and `.github/workflows/ci.yml` pins its accept:ui job
  to that same commit. The accept:ui job passes on the branch's PR (the conductor reads it from the PR;
  run 2 merges only once CI is green).
- The unit tests pass, the params test and the old-layout refusal case included.
- `npm run accept:ui --silent` prints `accept:ui: 6 workflows passed, 0 failed` on the new main.
- No file under `trial/` or `src/` names `stepper/sites/http` or `"sites", "http"`, and no workflow under
  `targets/` or `src/fixtures/` has a top-level `domain`.
- `src/render-golden.test.json` changes only in the five `resource_actions.py` hashes (the reviewer reads
  the diff).

```check
# The conductor runs this block before review.
$ git -C /home/claude/playwright-stepper-framework merge-base --is-ancestor 491814f HEAD
exit 0
needs the stepper checkout at /home/claude/playwright-stepper-framework
$ sh -c 'grep -q "ref: $(git -C /home/claude/playwright-stepper-framework rev-parse HEAD)" .github/workflows/ci.yml && ! grep -q 0238d32 .github/workflows/ci.yml && echo ci-pin-moved'
prints ci-pin-moved
needs the stepper checkout at /home/claude/playwright-stepper-framework
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run accept:ui --silent
prints accept:ui: 6 workflows passed, 0 failed
needs the network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
$ grep -rlE "stepper/sites/http|\"sites\", \"http\"" trial/*.mjs trial/phase4 src
exit 1
$ node -e "const fs=require('fs'),p=require('path');const fs2=[...fs.readdirSync('targets').flatMap(t=>{const d=p.join('targets',t,'workflows');return fs.existsSync(d)?fs.readdirSync(d).map(f=>p.join(d,f)):[]}),'src/fixtures/hooks-action.workflow.json'];const bad=fs2.filter(f=>'domain' in JSON.parse(fs.readFileSync(f,'utf8')));console.log(bad.length?'domain key in: '+bad.join(', '):'no top-level domain');process.exit(bad.length?1:0)"
prints no top-level domain
```

## Reference

- spec.md § Story 2, § Migration and compatibility
- map.md § Decisions so far (the stepper facts, the CI pin)
- `.github/workflows/ci.yml` (the accept:ui job)
- Stepper origin/main, read-only, in the stepper checkout: stepper/engine/params.py,
  stepper/engine/flowcheck.py, stepper/engine/glue/, stepper/tests/unit/test_action_params_declared.py,
  stepper/bootstrap/discovery.py

## Answer

Work started at b674c101cdc18c31305bcd15730fa9d6a78cb131. Test-only commit: 35b5e81. Fix round 1 started at 4926d41;
its test-only commit: 2800649.

**Built**

- Stepper checkout `/home/claude/playwright-stepper-framework`: `git fetch`, then `git merge --ff-only origin/main`,
  0238d32 -> **44b0d51ef7767fe6a895d37802a374c22ef2058c** (main, contains 491814f). Before it: `git status
  --porcelain` empty, no `out/stepper-installed.json`. Nothing committed there.
- `.github/workflows/ci.yml`: accept:ui's stepper `ref` 0238d32... -> 44b0d51ef7767fe6a895d37802a374c22ef2058c, and
  the comment now names 44b0d51 and why it is pinned. Nothing else in the file changed. Re-checked:
  `git diff 0238d32 HEAD -- requirements.txt` is empty, `pyproject.toml` has `requires-python = ">=3.10"`, CI is 3.11.
- `src/web/stepper-site/resource_actions.py`: imports `PageModule` / `GlueAction` from `stepper.engine.glue.*` and
  `Param` from `stepper.engine.params`; `action_prefix = "__app__"`; a `params = (...)` tuple on all nine actions.
- `src/web/stepper-site.test.ts`: the PageModule test now wants `action_prefix`, the `stepper.engine.glue` imports
  and no `stepper.engine.pages`. Two new tests parse the template: every action declares exactly the `extra` keys
  it reads (directly or through the module helpers `_resource`, `_values`, `_row_id`, `_expect_error`), with known
  stepper types; and the check itself fails on a removed declaration and on an extra one.
- `src/render-golden.test.json`: the five `resource_actions.py` hashes, nothing else.
- `trial/stepper.mjs`: `HTTP_DOMAIN` = `stepper/domains/http/register.py`; the refusal says "update the checkout to
  playwright-stepper-framework main 491814f or later"; header comments follow. `trial/accept-ui.mjs`
  `refuseIfOccupied()` and its header: the same path and message.
- Removed the top-level `"domain": "web"` line from the six `targets/*/workflows/*.json` and
  `src/fixtures/hooks-action.workflow.json` (one deleted line each, nothing else).
- `src/stepper-mjs.test.ts`, `src/phase4-judge.test.ts`, `src/phase4-driver.test.ts`: fake checkouts put the http
  domain under `stepper/domains/http/`. `src/stepper-mjs.test.ts` has a new case: an old-layout checkout (db and
  http under `stepper/sites/`, no `stepper/domains/`) is refused with exit 2, no workflow run, the tree unchanged,
  no manifest, and the message names `stepper/domains/http/register.py` and "main 491814f or later". Its recording
  fake Python also records `stepper/domains/`, so "the http domain is still there" checks the new place.
- `README.md` (UI section: the http domain's path and the refusal; CI section: the pin sentence), `targets/README.md`
  (accept:ui installs only the generated site; http ships with the stepper), `docs/PLAN-house-stack.md`
  (`stepper/domains/db/`).

**Proof** (all run after the last edit)

- Checkout and pin: `git -C /home/claude/playwright-stepper-framework merge-base --is-ancestor 491814f HEAD` exit 0;
  the ci-pin `sh -c` check printed `ci-pin-moved`. The accept:ui job on the PR is the conductor's to read.
- Unit tests: `node --test dist/web/stepper-site.test.js dist/stepper-mjs.test.js dist/render-golden.test.js
  dist/phase4-judge.test.js` -> `# tests 87, # pass 87, # fail 0`; `node --test dist/phase4-driver.test.js` ->
  `# tests 25, # pass 25, # fail 0`. At the test-only commit the same files failed for the expected reasons
  (no `action_prefix` / no `Param` import; "has no stepper/sites/http/register.py" against the new fake checkout;
  the old-layout checkout was not refused, exit 1 instead of 2). The whole Test command: left to the
  conductor's gate.
- `npm run accept:ui --silent` -> `accept:ui: 6 workflows passed, 0 failed, 68 screenshots` (exit 0, 3m46s, on
  44b0d51); afterwards no `out/stepper-installed.json` and the stepper checkout's status as before the run.
- `grep -rlE "stepper/sites/http|\"sites\", \"http\"" trial/*.mjs trial/phase4 src` -> exit 1, no output. The
  domain-key `node -e` check printed `no top-level domain`.
- `git diff src/render-golden.test.json`: 5 lines out, 5 in, each a `stepper-site/stepper/sites/<stem>/pages/
  resource_actions.py` hash.
- Extra, not a Done when: in a `git archive` copy of the stepper (scratch, not the checkout) with the todo and
  inventory sites rendered in, the stepper's `validate --json` passed inventory_stock, inventory_archive and
  todo_lifecycle; a `store_id_ass` typo failed with `unknown_param` ("did you mean 'store_id_as'"); and the
  stepper's own `pytest stepper/tests/unit/test_action_params_declared.py` passed 8/8 with the sites installed.

**Decisions**

- Params, read from the code, not the ticket's list:
  - `amount` is `number`, not `int`: `CounterAction` takes any finite number with `expect_error`, and
    `inventory_stock.json` sends `"amount": 1.5` with `expect_error: true`; `int` rejects 1.5, and the new main's
    `run` checks params at plan time, so `int` would fail that workflow. A whole number without `expect_error` is
    still the action's own check at run time.
  - `AssertRowAction` also reads `present` (not in the ticket's list), declared `bool`, default `true`; the
    workflows use it.
  - `required=True` where the code always fails without the key: `resource` everywhere; `values` on create, edit,
    assert_detail, assert_row; `id` on edit, open_detail, delete, counter, action; `amount` on counter; `action`
    on the custom action. The custom action's `values` / `expect_error` share `one_of="outcome"` (it needs exactly
    one; one_of enforces at least one, and the action still refuses both). Defaults: `page` 1, `present` true.
- Params are written inline, one `Param(...)` per line in each class, rather than shared constants: the stepper's
  own params test and the new TS test both read declarations inside `params = (...)`.
- The old-layout test builds the old checkout as "the domains under `stepper/sites/`" (a loop over db and http),
  which also keeps the literal old path out of `src/`, as the Done when's grep asks.
- The stepper's `stepper/sites/db/` is left alone: after the fast-forward it shows as untracked (`?? stepper/sites/db/`,
  only `__pycache__/*.pyc` and `artifacts/stepper.db` from earlier runs on the old layout, ignored by the old
  `.gitignore`). It is not a component (no `register.py`, no `workflows/`), accept:ui ran fine with it, and the
  ticket allows only the fast-forward in that repo.

**Shortcuts taken**

- The TS params test parses Python with regexes, as the stepper's own test does with `ast`: it sees
  `extra.get("k")`, `extra["k"]` and `"k" in ...extra` with literal keys, in the class and in module-level helpers.
  A dynamic read (`extra[name]`) would be missed. Worth upgrading only if the template starts reading keys
  dynamically; the stepper's own `test_action_params_declared.py` passing on the installed site is the backstop.

**For later tickets**

- 02/05: the new main's `run` already validates params at plan time (`PlanValidator` -> `flowcheck.step_issues`),
  so a misspelled key now fails a run there too, before ticket 02's own validation.
- The local checkout is at 44b0d51 and CI pins the same commit. Ticket 09 records this commit; do not pull.
- The stepper checkout shows `?? stepper/sites/db/` (stale, see Decisions). Any check that wants `git status
  --porcelain` empty there will see it; it predates this ticket's code and is not installed by anything here.

**Review fixes** (round 1; all proof below run after the last edit)

1. major, accept-ui's old-layout refusal exited 1. Reproduced first: the new unit case failed with `1 !== 2` at
   2800649. `trial/accept-ui.mjs`: `fail(message, code = 1)`, and the missing-`stepper/domains/http/register.py`
   refusal now calls it with 2 (header comment says so); its other refusals keep 1, the spec names only this one.
   New case in `src/stepper-mjs.test.ts`, "accept-ui refuses an old-layout checkout with exit 2 before it builds
   anything, naming main 491814f": a fake old-layout STEPPER_DIR (db and http under `stepper/sites/`, no
   `stepper/domains/`), a recording fake Python; asserts exit 2, the message names `stepper/domains/http/register.py`
   and "main 491814f or later", no target line printed, no workflow ran, the checkout's tree unchanged,
   `out/accept-ui/todo/` untouched (same inode and mtime, or still absent), no manifest. Proof:
   - `node --test dist/stepper-mjs.test.js dist/web/stepper-site.test.js dist/render-golden.test.js
     dist/phase4-judge.test.js dist/phase4-driver.test.js` -> `# tests 113, # pass 113, # fail 0`.
   - The acceptance case that failed the review, `node --test --test-name-pattern="refuses it before it builds
     anything" plans/trial-run-2/acceptance/story_2_...test.mjs` -> `# pass 1, # fail 0`.
   - `npm run accept:ui --silent` -> `accept:ui: 6 workflows passed, 0 failed, 68 screenshots`, exit 0 (3m49s);
     afterwards no `out/stepper-installed.json`, stepper checkout status unchanged (`?? stepper/sites/db/` only).
   - The check block's other commands re-run: `merge-base --is-ancestor` exit 0, `ci-pin-moved`, the sites/http
     grep exit 1, `no top-level domain`; `src/render-golden.test.json` diff still 5 lines out, 5 in.
2. minor, `amount` / `page` types: left as they are, noted here. `amount` stays `number` (the reviewer agrees
   `int` would refuse `inventory_stock.json`'s 1.5). `_execute` still accepting a numeric string "3" is kept on
   purpose: a `{{name}}` value skips the type check at validate time and arrives as text at run time, so dropping
   that branch would break a stored-value amount. `page` declared `int` while `_execute` refuses "2": a workflow
   writing `"page": "2"` validates and then fails at run with `extra.page must be a whole number from 1, got '2'`,
   a clear message, and no workflow does it. Not changed because the template has no Python test in CI's unit
   job to prove a logic change against; worth aligning (`int(number.strip())` on a string) when one exists.
3. minor, `PARAM_TYPES` is a hand copy: its comment in `src/web/stepper-site.test.ts` now names
   `stepper/engine/params.py` (main 44b0d51) as the source of truth and says to update the set when that file
   changes. Re-checked by hand: the 19 names match the 19 `DataType(...)` entries in the checkout's TYPES.
   No live comparison against the checkout: CI's unit job has none.

## Review findings (round 1, single review)

SPEC
- Stepper checkout on main 491814f or later, and the ci.yml accept:ui pin on that same commit: MET (conductor). I confirmed it myself: HEAD is 44b0d51ef7767fe6a895d37802a374c22ef2058c, `merge-base --is-ancestor 491814f HEAD` exits 0, and the pin check prints `ci-pin-moved`. Whether the accept:ui job passes on the PR is for the conductor to read; `gh` GraphQL is blocked here.
- Unit tests pass, the params test and old-layout refusal case included: MET (conductor)
- `npm run accept:ui --silent` prints `6 workflows passed, 0 failed`: MET (conductor)
- No `stepper/sites/http` under trial/ or src/, and no top-level `domain` in any workflow: MET (conductor)
- `src/render-golden.test.json` changes only in the five resource_actions.py hashes: MET. I read the diff: exactly the five `stepper-site/stepper/sites/<t>/pages/resource_actions.py` lines changed.
- Acceptance tests for what this ticket delivers (Story 2, old-layout refusal by accept-ui.mjs): NOT MET. The test prints `trial/accept-ui.mjs should refuse ... with exit 2: ... 1 !== 2`.
- scope: OK. Everything outside the ticket's Touches list is flow bookkeeping: `plans/trial-run-2/map.md` and `learnings.md`. ci.yml changed only the pin and its comment. I re-checked that requirements.txt is unchanged between 0238d32 and 44b0d51, that the new main has `requires-python >=3.10`, and that CI uses 3.11.
- test first: OK. Commit 35b5e81 adds the params test and the old-layout case. The params test fails without the template change, because nothing in the template declared `Param`.

QUALITY
1. major `trial/accept-ui.mjs` (`refuseIfOccupied()`, where it calls `fail()` at line ~50 and that calls `process.exit(1)`): the old-layout refusal exits 1, not the 2 the spec requires. Change: exit 2 for this refusal, for example by giving `fail` an exit-code argument or adding a usage-refusal variant. Add a unit case in `src/` with a fake old-layout STEPPER_DIR, asserting exit 2, a message naming 491814f, and nothing built. No unit test covers accept-ui's refusal today, which is how this got past the gate.
2. minor `src/web/stepper-site/resource_actions.py`: `amount` is declared `number` where the ticket says `int`.
   - Justified: `inventory_stock.json` uses `amount: 1.5` with `expect_error`, and `int` would refuse that.
   - Left over: the code also accepts a numeric string such as "3", which `number` now refuses at validate time. `page` is the reverse: `int` accepts "2" but `_execute` refuses it.
   - Change: either leave this and note it, or have `_execute` match the declared types.
3. minor `src/web/stepper-site.test.ts`: `PARAM_TYPES` is a hand copy of the stepper's `TYPES` and can drift from it silently. Point the comment at `stepper/engine/params.py` as the source of truth, or check it against the checkout when one is present.

Level 3 hostile-caller probe, input by input:
- STEPPER_DIR (the old/new layout check): a missing or old checkout is refused before anything is installed in both scripts. Only the exit code is wrong, as above.
- `HTTP_DOMAIN`: a constant, so not caller-controlled.
- Workflow `extra` keys, now held to the declared params: misspelled keys are refused. A `{{name}}` reference bypasses the type check at validate time, but `_execute` still checks types at run time.
- Removing the top-level `domain`: no effect on routing.
- CI `ref`: a full SHA with `persist-credentials: false`, and no secrets.

I found no way to skip a check, reach a secret or lose data.

Side effects: none. I ran the acceptance subset with TMPDIR set to the scratchpad, and it cleaned up after itself. Both repos' `git status` are unchanged; the stepper checkout's `?? stepper/sites/db/` was already there.

Files: /home/claude/seeded-codegen/trial/accept-ui.mjs, /home/claude/seeded-codegen/src/web/stepper-site/resource_actions.py, /home/claude/seeded-codegen/src/web/stepper-site.test.ts, /home/claude/seeded-codegen/plans/trial-run-2/acceptance/story_2_workflows_run_and_validate_on_the_new_stepper_main.test.mjs, /home/claude/seeded-codegen/plans/trial-run-2/spec.md (line 322)

REVIEW: FAIL
