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
