# Move the checkout, the CI pin and the generated site to the new stepper main

Type: task
Status: open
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
