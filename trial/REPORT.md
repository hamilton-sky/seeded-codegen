# Trial report: seeded-codegen v2 vs a plain AI agent

Run on 2026-11-30. 5 CRUD API tasks, 2 workflows, 2 models (Haiku 5.5, Opus 5.5), 2 runs each: 40 runs in all.

## Verdict

On simple CRUD APIs, both workflows met every request: 216 of 216 acceptance checks, with no cleanup needed.
Seeded-codegen did it **9 to 12 times cheaper and 5 to 9 times faster**, with deterministic output.
But the absolute savings are small (about $0.016 per task with Haiku), and the generator itself took about
580 lines of new code, partly shaped by these tasks. So the idea holds up as a **reliability and
consistency tool for a narrow, repeated domain**, not yet as a way to cut total cost.

## Results

| Arm | Model | Runs | Acceptance passed | Avg model cost / task | Avg time / task | Spec retries | Avg output tokens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Plain agent | Haiku 5.5 | 10 | 54 / 54 | $0.0174 | 59 s | n/a | 11,967 |
| Plain agent | Opus 5.5 | 10 | 54 / 54 | $0.3972 | 82 s | n/a | 6,454 |
| Seeded v2 | Haiku 5.5 | 10 | 54 / 54 | $0.0014 | 12 s | 1 | 853 |
| Seeded v2 | Opus 5.5 | 10 | 54 / 54 | $0.0432 | 9 s | 0 | 261 |

Costs are what the Claude CLI reports (`total_cost_usd`, list prices), summed over every call including retries.
Per-run data is in `results/all-runs.json`. Each run's spec, generated app and acceptance output is under `results/runs/`.

- **Correctness:** no difference. Every run of both arms passed all acceptance tests, so these 5 tasks are too easy to separate the arms.
- **Retries:** 1 in 20 seeded runs. Haiku put `authorId` both in `fields` and in `refs`, and the validator's message fixed it on the next try.
- **Cleanup:** none needed in either arm. No plain-agent output added dependencies.
- **Smart vs cheap model:** Opus bought nothing on correctness in either arm and cost 23 to 31 times more. Haiku is enough here.

## What the numbers leave out

1. **The generator's own cost.** v2 is about 580 lines (`src/http/`). At $0.016 saved per task with Haiku, model savings alone never pay that back. The real payoff would have to come from review time: a 30-line spec is quicker to check than 150 to 600 lines of hand-written server.
2. **Coverage was tailored.** v2 was written after reading the tasks. Counters (`POST /items/:id/adjust`) exist only because task 4 asked for them. Every new kind of rule means generator work before any model can use it.
3. **Requests outside the spec.** None of these tasks needed something v2 can't express. When one does, the seeded arm may quietly approximate it, while a plain agent would just write the code. That's the biggest open risk.
4. **Sample size.** 2 runs per cell shows large gaps, not small ones.

## Where it should and shouldn't be used

- **Use it** for many similar APIs where uniform structure matters, where cheap models should do the work, and where you want to review a spec instead of code.
- **Skip it** for one-off or unusual requests, since a cheap plain agent already gets simple CRUD right for about 2 cents.

## Next tests worth running

1. A harder batch: 6 to 10 resources with cross-resource rules, where plain agents have more room to slip.
2. Out-of-coverage requests: does the seeded arm refuse, approximate, or silently drop the rule?
3. Time a person reviewing a spec vs. reviewing the plain agent's code, since that is where any real saving lies.

## Reproduce

```bash
npm ci && npx tsc -p tsconfig.json
node dist/http/build.js examples/http/blog.spec.json /tmp/blog   # validate + generate + gate
APP_DIR=/tmp/blog node --test trial/acceptance/05-blog.test.mjs  # acceptance
trial/run-plain.sh 05-blog claude-haiku-5-5 1                    # arm B, one run
node trial/run-seeded.mjs 05-blog claude-haiku-5-5 1             # arm A, one run
```
