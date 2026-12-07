# Hybrid ("scaffold + agent") first measurement, 4 apps, Sonnet

**What ran.** Four held-out apps (rota, clinic, expenses, workorders), two arms each, one run each, Sonnet subagents with the plain agent's tools (shell, edit, curl; no CLI sandbox). **Plain**: the plain brief. **Hybrid**: the same brief plus the generator (`build --scaffold`) and its book; the agent writes `spec.json`, builds the scaffold, then edits freely and checks by running the app. Acceptance is the held-out `trial/acceptance/{19,13,14,16}-*.test.mjs` over HTTP, run afterwards by hand with `APP_DIR=<app>`.

| App | Plain | Hybrid | Agent time plain / hybrid | Tokens plain / hybrid |
|---|---|---|---|---|
| rota | 12/12 | 11/12 | 417 s / 304 s | 140k / 148k |
| clinic | 18/20 | 18/20 | 402 s / 251 s | 147k / 128k |
| expenses | 16/16 | 16/16 | 518 s / 316 s | 159k / 153k |
| workorders | 16/17 | 16/17 | 739 s / 500 s | 202k / 167k |
| **All** | **62/65 (95%)** | **61/65 (94%)** | 2076 s / 1371 s (-34%) | 648k / 596k (-8%) |

Against the old codegen arm on the same apps (rerun, Haiku 55% / Opus 70% overall), hybrid reaches the plain agent's level: within 1.5 points here, inside the 5-point bar.

**What this does and does not show**
- It shows the blind loop was the problem: with tools and no gate on custom code, the generated structure plus Sonnet matches plain Sonnet on behaviour and is about a third faster. The agent edited tests, routers and rules freely; the rules the spec cannot say (overlaps, budgets, uploads, CSV) were hand-written and tested.
- It does **not** show a cost win: subagent costs were not recorded, only tokens (-8%). The 60%-of-plain cost bar is unmeasured.
- Design was not scored. Two hybrid builds (expenses, workorders) chose the shadcn kit, not panel-frame-ui; the screenshots were not judged.
- n = 4 apps, 1 run each, 3 to 4 tests apart. Treat as a signal, not a result.
- Harness caveats: plain arms for rota and expenses were left unfinished by a tooling outage in the subagents (rota never started the server; expenses had no UI), yet pass the HTTP tests; acceptance does not cover the UI. The hybrid workorders agent was switched to Opus by the platform part-way ("earlier model could not be used"), so that cell is not pure Sonnet. Agents shared one container and could in principle read the repo; the briefs forbade it and the hybrid sandbox copy held no targets or acceptance files.
- The CLI harness (`trial/phase4/driver.mjs`) was not used: the Claude CLI is not signed in in this container. Wire the hybrid arm into the driver (plain isolation + the scaffold step) before a full 12-app run.

**Next, in order:** (1) wire the arm into the driver and rerun the 12 apps with cost and design scored; (2) decide the default kit for the hybrid brief (panel-frame-ui, to keep the design lead); (3) if it holds, shrink the spec to structure and retire the hook machinery.

## Rerun on 6 apps (rota, clinic, expenses, workorders, conference, grants), Sonnet, 2026-12-07

Same method as above, every app built fresh by both arms; the hybrid brief now says to use the panel-frame-ui kit. Held-out acceptance run afterwards.

| App | Plain | Hybrid | Time plain / hybrid | Tokens plain / hybrid |
|---|---|---|---|---|
| rota | 12/12 | 12/12 | 485 s / 347 s | 158k / 149k |
| clinic | 18/20 | 20/20 | 435 s / 283 s | 147k / 146k |
| expenses | 16/16 | 16/16 | 470 s / 389 s | 163k / 154k |
| workorders | 17/17 | 17/17 | 646 s / 266 s | 181k / 154k |
| conference | 15/15 | 15/15 | 633 s / 518 s | 187k / 198k |
| grants | 15/15 | 15/15 | 611 s / 328 s | 181k / 155k |
| **All** | **93/95** | **95/95** | **3279 s / 2130 s (-35%)** | **1.017M / 0.956M (-6%)** |

**Cost, how it was measured.** It was not billed per run: the subagent runner reports one total token count per agent, with no input/output/cache split. Dollars are therefore an estimate: tokens x $1 to $3 per million (a blended guess for a cache-heavy agent run) gives $1.0 to $3.0 plain and $1.0 to $2.9 hybrid. Treat the two arms as equal in cost; the 60%-of-plain bar is not shown. The whole rerun used about 2M tokens.
**Design** was not scored (no judge available). Screenshots of all 12 apps (first three pages, empty database) are in the artifact https://claude.ai/artifact/H9rSgrzHHWQv9S4pTeZrGg.
**Caveats.** One run per app, one model. Agents ran in the same container and could in principle read the repo; the briefs forbid it. None of the agents opened every page in a browser.

## Design fixes and a 4-app rerun (rota, clinic, conference, grants), 2026-12-07

A blind designer pass on the 6-app screenshots scored plain 61 and hybrid 53. The scaffold UI was then changed: icons picked from resource names (no more two-letter chips), the nav brand written as words, a hint line under "No records yet", spacing between section titles and cards, stat cards no longer stretched to the tallest card, a one-row sign-in with a placeholder instead of labels stacked above the boxes, and a softer corner radius in the `ocean` theme (it was pill-shaped). Hybrid was rebuilt on four apps (plain builds reused); all 62 of 62 acceptance tests pass.

Blind design score, same method, one designer pass on the new screenshots: **plain 56.8, hybrid 55.5** (rota 50/56, clinic 47/56, conference 62/53, grants 68/57, plain/hybrid). The same judge scored the plain apps 5 to 19 points differently from the first pass (clinic 66 then 47), so the pass-to-pass noise is about 10 points: read this as parity, not a win. Tokens for the four rebuilds: 648k.
