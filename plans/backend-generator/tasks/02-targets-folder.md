# Set up the targets/ folder: eight sample projects, five wired to the trial

Type: task
Status: open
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
