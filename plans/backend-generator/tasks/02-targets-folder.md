# Set up the targets/ folder: eight sample projects, five wired to the trial

Type: task
Status: resolved
Blocked by: —
Test first: no
Level: 1
Acceptance: npm run build --silent && node --test plans/backend-generator/acceptance/story_2_browse_the_sample_targets.test.mjs
Touches: targets/

Create the new folder `targets/` (spec.md § Story 2). It is where the generator is judged against many
different projects, not one (`docs/WHAT-WE-ARE-BUILDING.md` § "How we test it").

- `targets/README.md` (new): what a target is (a sample project with its requests in plain words, and,
  once wired, a spec and an acceptance file), the `target.json` shape, which targets are wired now and
  which wait for later phases, and how to run them (`npm run accept:backend`, added by ticket 07; say so).
- One subfolder each for `todo`, `inventory`, `blog`, `booking`, `realworld`, `sky-brain-ids`, `books` and
  `contacts`, each with a `requests.md` written in plain words: what the person asks for, as a user would
  say it, with no spec fields and no code. For the five trial tasks, base it on `trial/tasks/0N-*.md` plus
  the rules in `trial/tasks/COMMON.md` that matter to the request. For `booking` (dates, overlapping
  bookings are refused), `realworld` (the public RealWorld "Conduit" API: users, articles, comments, tags,
  favourites; its official API test suite is the judge) and `sky-brain-ids` (sky-brain's Identities
  feature, compared later with the hand-written version), write the request from
  `docs/WHAT-WE-ARE-BUILDING.md` and `docs/PLAN-house-stack.md`, and say at the top that no spec or
  workflow exists yet (later phases).
- `target.json` in `todo`, `books`, `contacts`, `inventory` and `blog` only:
  `{"spec": "examples/http/<todos|books|contacts|inventory|blog>.spec.json", "acceptance": "trial/acceptance/0N-<same>.test.mjs"}`
  (repo-relative). Do not copy the spec or the acceptance file.

## Not in this ticket

- Specs or workflows for `booking`, `realworld`, `sky-brain-ids` — later phases (brief: Out).
- The script that reads `target.json` — ticket 07.

## Done when

- `targets/README.md` (new) exists and names all eight subfolders.
- Each of the eight subfolders has a non-empty `requests.md`.
- Exactly five `target.json` files exist, and both paths in each point at existing files.

```check
# The conductor runs this block before review.
$ node -e 'const fs=require("fs");const all=["todo","inventory","blog","booking","realworld","sky-brain-ids","books","contacts"];const readme=fs.readFileSync("targets/README.md","utf8");let bad=all.filter(n=>!readme.includes(n)||!(fs.statSync("targets/"+n+"/requests.md").size>0));const wired=all.filter(n=>fs.existsSync("targets/"+n+"/target.json"));for(const n of wired){const j=JSON.parse(fs.readFileSync("targets/"+n+"/target.json","utf8"));if(!fs.existsSync(j.spec)||!fs.existsSync(j.acceptance))bad.push(n)}if(bad.length||wired.length!==5){console.log("bad: "+bad.join(", ")+" wired="+wired.length);process.exit(1)}console.log("targets ok: 8 folders, 5 wired")'
prints targets ok: 8 folders, 5 wired
```

## Reference

- spec.md § Story 2, § Decisions ("books and contacts in targets/", "Wiring targets to specs")
- `trial/tasks/` (read-only), `examples/http/` (read-only), `trial/acceptance/` (read-only)
- `docs/WHAT-WE-ARE-BUILDING.md` (read-only): the target list

## Answer

**Built**
- `targets/README.md` (new): what a target is, the `target.json` shape with an example, a table of all eight targets (wired now or later phase), and how to run them (`npm run accept:backend`, `node trial/accept-backend.mjs <target> ...`, stated as added by ticket 07 and not there yet).
- `targets/{todo,books,contacts,inventory,blog,booking,realworld,sky-brain-ids}/requests.md` (new): plain-word requests, no code blocks, no spec fields.
- `targets/{todo,books,contacts,inventory,blog}/target.json` (new): `{"spec": "examples/http/<name>.spec.json", "acceptance": "trial/acceptance/0N-<name>.test.mjs"}`, repo-relative (`todo` points at `todos.spec.json` / `01-todos.test.mjs`).

**Proof**
- README names all eight, each requests.md non-empty, exactly five target.json with both paths existing: the check block's `node -e` printed `targets ok: 8 folders, 5 wired`, exit 0; `find targets -name target.json | wc -l` → 5; `wc -c targets/*/requests.md` → 690 to 1000 bytes each.
- Acceptance story 2 (`node --test plans/backend-generator/acceptance/story_2_browse_the_sample_targets.test.mjs`): pass 4, fail 0.

**Decisions**
- The five trial requests are rewritten from `trial/tasks/0N-*.md` in user words, keeping the URL path (e.g. "at /todos") and the 404/400/409 outcomes a user of an API would ask for; from `COMMON.md` only the JSON-error, 404 and 400 rules (and server-made ids) are kept. "Data in memory, no database" and the Node/`npm start` rules were left out: they are about how v2 was built, not what the person asks.
- `booking`, `realworld`, `sky-brain-ids` start with "No spec or workflow exists for this target yet." `booking` is written as rooms booked by date range with overlaps refused; `realworld` lists the Conduit features; `sky-brain-ids` stays general (workspace scoping, house-stack fit, sky-brain's own checks) because the repo has no detail of that feature, and says its exact requests are taken from the hand-written feature when wired.

**Shortcuts taken**: none.

**Review fixes**
- Floor guard, ticket-edit: the earlier attempt was judged against a batch start commit, not this build's start (`cbd531a`). Rebuilt from `cbd531a`: the text above `## Answer` is byte-identical to `git show cbd531a:plans/backend-generator/tasks/02-targets-folder.md` apart from the Status line (checked with `diff`). The `targets/` files from the earlier attempt are already in the tree at `cbd531a` and were re-checked fresh: the check block printed `targets ok: 8 folders, 5 wired` (exit 0), `find targets -name target.json | wc -l` → 5, `wc -c targets/*/requests.md` → 690 to 1000 bytes, acceptance story 2 → pass 4, fail 0. No code change was needed.

**For later tickets**
- 07: `targets/README.md` already describes `npm run accept:backend` and `node trial/accept-backend.mjs <target> ...` and ends with "Neither exists yet: ticket 07 of the backend-generator plan adds them." Drop that line when the script lands (07's Touches would need `targets/README.md`). The accept script should read `targets/*/target.json` and skip folders without one.

## Review findings (round 1, floor guard)

floor guard: the diff weakens the bar instead of meeting it
ticket-edit: plans/backend-generator/tasks/02-targets-folder.md: text outside the Status line and the Answer was changed
if a finding is intended, the ticket needs a line like: Floor: allow <category>
