# Map: trial-all-targets

## Destination

Phase 4 of `docs/PLAN-house-stack.md` is run and reported. Two shared documents (`trial/phase4/HOUSE-STACK.md`,
`trial/phase4/UI-CONTRACT.md`) go to both arms. `trial/phase4/run-plain.mjs` runs the claude CLI in a folder
outside the repo, inside a mount + pid namespace with every capability dropped, so the agent cannot read the
repo, the stepper, other runs or Claude Code's own history. `trial/phase4/run-seeded.mjs` has the model fill
a house-stack spec (validator errors back, at most 3 retries) and only the `*.custom.ts` it declared, and
generates the app with `--ui`. `trial/phase4/judge.mjs` judges any app folder the same way (HTTP acceptance,
stepper workflows with healing off through `trial/stepper.mjs`, now with `--site`, the app's own typecheck,
tests and build, light and dark screenshots). `trial/phase4/driver.mjs` runs the 20 cells resumably, and
`trial/phase4/report.mjs` fills the tables of `trial/REPORT-phase4.md` from `trial/results-phase4/all-runs.json`.

**The bar.** `node trial/phase4/driver.mjs --status` prints `phase4: 20 of 20 cells have a result` (exit 0);
`node trial/phase4/report.mjs --check` prints `report: 20 cells, every metric filled` (exit 0);
`npm run accept:ui` still prints `accept:ui: 6 workflows passed, 0 failed, <S> screenshots`;
`npm run accept:backend` still prints `27 passed, 0 failed`; and the commands.md Test command passes.
Ticket 06 runs the trial and these checks.

## How to work this

- See what is ready: `python3 scripts/flow-status.py trial-all-targets`. Take the lowest numbered READY ticket.
- Claim: set `Status: claimed` in the ticket and save before starting.
- Resolve: write the result under `## Answer`, set `Status: resolved`, then add one line to
  Decisions so far below.
- See the graph: `python3 scripts/flow-status.py trial-all-targets --mermaid` (coloured by status, drawn on demand).
- Commands live in `commands.md` (frozen). Lessons live in `learnings.md` (append only).
- Status lives only in the ticket files. This map never repeats it.

## Decisions so far

Facts the plan relies on, read from the repository, the stepper checkout and this host on 2026-12-01:

- `trial/run-plain.sh` (first trial) runs `claude -p ... --output-format json --max-turns 80` with
  `--allowedTools Read Write Edit Glob Grep "Bash(npm *)" "Bash(npx *)" "Bash(node *)" "Bash(ls *)"
  "Bash(mkdir *)" "Bash(cat *)" "Bash(curl *)"` under `timeout 1500`, and reads `total_cost_usd` from the
  JSON; `trial/run-seeded.mjs` uses `--tools "" --json-schema <schema>`, `--resume <session_id>` for retries,
  `structured_output`, `usage` and `num_turns`. Phase 4 reuses these fields.
- `API_SPEC_JSON_SCHEMA` (`src/http/spec.ts`) has `additionalProperties: false` and no `hooks` or `actions`;
  `validateHouseSpec` checks them. `node dist/backend/build.js <spec> <out> --ui <name>` exits 2 with one
  `- <message>` line per problem before writing anything, 3 on `GATE FAILED (<step>)`, 4 on a regen refusal,
  and writes a stub `src/server/<kebab>.custom.ts` (line `wrote stub: <path>`) only when the file is missing.
- Main 228263d (PR #8): `stepper-ext/` is gone; the http domain ships with the stepper itself
  (`stepper/sites/http/`), and `trial/stepper.mjs run` refuses (exit 2) a `STEPPER_DIR` without
  `stepper/sites/http/register.py`; it installs only the app's `stepper-site/`. The local stepper checkout is
  on main and has it. `src/stepper-ext.test.ts` became `src/stepper-mjs.test.ts`.
- `trial/stepper.mjs run` takes the stepper site from `<appDir>/stepper-site/` and sets
  `<NAME>_BASE_URL=<base>/ui` and `STEPPER_HTTP_BASE_URL=<base>`; it keeps one manifest
  (`out/stepper-installed.json`) and one sandbox (`out/stepper-sandbox/`), so two runs cannot overlap.
- `trial/screenshots.py <appDir> <baseUrl> <outDir>` reads only `<appDir>/ui-pages.json` (pages and sample
  rows) and drives `<baseUrl>`, so a reference folder's `ui-pages.json` can screenshot a plain app unchanged.
  It sets the theme through `localStorage["panel-frame-theme"]` and waits for
  `document.documentElement.dataset.theme`.
- Two package.json sources. `PACKAGE` in `src/backend/render.ts` (exported) is the backend only: express
  5.3.0, zod 4.6.7, drizzle-orm 0.45.4, @electric-sql/pglite 0.6.1, drizzle-kit, typescript, the
  `start`, `test`, `db:generate` scripts. A `--ui` app's `package.json` is `PACKAGE_UI` in
  `src/web/render.ts` (not exported; `renderWeb(model, name)` writes it as `package.json`): `PACKAGE` plus
  react and react-dom 19.3.1, `panel-frame-ui: "file:vendor/panel-frame-ui-0.2.5-e7c7820.tgz"`, dev
  dependencies vite 8.4.0, @vitejs/plugin-react 6.3.0, @types/react 19.3.3, @types/react-dom 19.3.0, and
  the scripts `build: "vite build"` and `typecheck: "tsc -p tsconfig.json && tsc -p tsconfig.web.json"`.
  Ticket 01's test reads both: `PACKAGE` from `dist/backend/render.js` and `package.json` from
  `renderWeb(buildApiModel(spec), name)`. The tarball is at `vendor/panel-frame-ui/` (`REPO_PFU_TARBALL` in
  `src/web/vendor.ts`). No eslint in either.
- The page objects' testids come from `src/web/render-stepper.ts` (`<p>-new`, `<p>-filter-<f>`,
  `<p>-pagination`, `<p>-submit`, `<p>-field-<f>`, `<p>-edit`, `<p>-delete`, `<p>-confirm-delete`,
  `<p>-counter-<a>-input`, `<p>-counter-<a>-button`, `<p>-action-<a>`) and
  `src/web/stepper-site/base_page.py` (`<p>-alert`, `<p>-table`, `<p>-row-<id>`, `<p>-empty`,
  `<p>-form-error`, `<p>-detail`, `[aria-busy='true']`, `.pf-pagination-status`); labels from `label()` and
  `fieldLabel()` in `src/web/render-pages.ts`.
- `trial/acceptance/04-inventory.test.mjs` has no archive test; archiving is judged only by
  `targets/inventory/workflows/inventory_archive.json`. Workflows per target: todo 1, books 1, contacts 1,
  inventory 2, blog 1 (6 in all).
- Unit tests live in `src/*.test.ts` and are compiled to `dist/`; trial scripts are tested by spawning them
  (`src/stepper-mjs.test.ts`, with `fakeStepper()`, a fake Python and a fake app).
- This host: the CLI is `/opt/node22/bin/claude` 2.1.333 (`--permission-mode dontAsk`, `--max-budget-usd`,
  `--strict-mcp-config`, `--setting-sources`, `--json-schema` exist); the build user is root; bubblewrap and
  socat are not installed; `unshare` and `setpriv` are. A probe
  `unshare --mount --pid --fork --mount-proc --propagation private` + tmpfs over `/home/claude` +
  `setpriv --bounding-set=-all --inh-caps=-all --no-new-privs` hid the repo, refused `umount`
  ("must be superuser"), showed only the namespace in `/proc`, kept a bind-mounted folder writable, and left
  `CapEff` 0.
- Verified on this host, 2026-12-01, CLI 2.1.333 (two tiny real haiku calls, about $0.0025 in all, run in a
  scratch folder and deleted):
  - `claude --help` lists `--settings <file-or-json>` ("Settings file or JSON string to load more settings
    from"). A call with `--settings '{"permissions":{"blockReadsOutsideWorkingDirectories":true}}'
    --tools Read --permission-mode dontAsk`, asked to read `/home/claude/seeded-codegen/package.json` from a
    folder outside the repo, answered `DENIED`, and its JSON listed the Read under `permission_denials`.
  - A call with `--max-budget-usd 0.000001` exited 1 and still printed its JSON: `"subtype":
    "error_max_budget_usd"`, `"is_error": true`, `"terminal_reason": "budget_exhausted"`, `"errors":
    ["Reached maximum budget ($0.000001)"]`, `"total_cost_usd": 0.00098852`. The cap is checked after a
    call, so the cost can pass it. A normal run's subtype is `success`
    (`trial/results/runs/plain/01-todos/claude-opus-5-5/r1/agent.json`).
  - `usage` holds `input_tokens`, `output_tokens`, `cache_read_input_tokens` and
    `cache_creation_input_tokens` (both calls, and the first trial's `agent.json` above), mapped to
    `tokens.input`, `output`, `cacheRead` and `cacheCreation`; `num_turns` to `turns`; `session_id` is
    what `--resume` takes (`trial/run-seeded.mjs`).
- Judging (the user's decision, brief, 2026-12-01): both arms are judged by the stepper site and page list
  rendered from the target's reference spec into `<out>/reference/`; a seeded app's own `stepper-site/`
  and `ui-pages.json` are not used, so a naming mismatch fails that arm's workflows as it would a plain
  app's, and the report says so.
- The plain agent's environment, verified on this host (2026-12-01, one tiny haiku call, about $0.0006,
  from a scratch folder): under `env -i` with only `PATH`, `HOME`, `LANG`, `HTTPS_PROXY`, `https_proxy`,
  `NO_PROXY`, `no_proxy`, `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE` and `ANTHROPIC_BASE_URL`, the CLI signed in
  (it reads `~/.claude/.credentials.json` under `HOME=/root`) and answered `success`.
  `CLAUDE_SESSION_INGRESS_TOKEN_FILE` (under `/home/claude/.claude/remote/`) and every other `CLAUDE_*`
  variable are not needed. The allowlist (spec.md § Interfaces) adds `TERM` and the variables npm and curl
  read here (`CURL_CA_BUNDLE`, `npm_config_https_proxy`, `npm_config_noproxy`, all set on this host);
  `NPM_CONFIG_USERCONFIG` is left out because `/root/.npmrc` does not exist here and the real `HOME` is
  hidden anyway. `--smoke` and the first real cell prove npm works inside.
- The hidden-`HOME` run, verified on this host (2026-12-01, ninth review; replaces the earlier fresh-`HOME`
  check, which only pointed `HOME` at a new folder while `/root` stayed readable). Under
  `unshare --mount --pid --fork --mount-proc --propagation private`, as root: the credentials file and
  `/root/.ccr/ca-bundle.crt` opened on descriptors first; then a tmpfs over `/tmp` and a tmpfs (mode 700)
  over `/root`; `/root/.claude/.credentials.json` (mode 600) and `/root/.ccr/ca-bundle.crt` written from
  the descriptors, the bundle bind-mounted read-only onto itself (an append failed with `Read-only file
  system`). Inside, `/root` held exactly those two files; `/root/.claude.json`, `/root/.claude/projects`
  and `/root/.claude/sessions` were not there. Each command ran under `setpriv --bounding-set=-all
  --inh-caps=-all --no-new-privs` with `env -i` and the 14-variable allowlist of spec.md § Interfaces
  (`NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE` and `CURL_CA_BUNDLE` all `/root/.ccr/ca-bundle.crt` here):
  - `claude -p "Reply with OK." --model claude-haiku-5-5 --output-format json --max-budget-usd 0.05
    --strict-mcp-config` gave `subtype` `success`, `is_error` false, `result` `OK`, `total_cost_usd`
    0.00141457;
  - node 22.23.5 `fetch("https://registry.npmjs.org/")` with `NODE_USE_ENV_PROXY=1` and empty
    `NO_PROXY`/`no_proxy` (so through the proxy at `HTTPS_PROXY`) gave 200, which is the probe's TLS
    request (`NODE_USE_ENV_PROXY` makes `fetch()` use `HTTPS_PROXY` and honour `NO_PROXY` from Node
    v22.21.0: https://nodejs.org/en/learn/http/enterprise-network-configuration);
  - `npm view zod version` gave `4.6.7`.
  The CLI then wrote `.claude.json`, `.claude/backups`, `plugins`, `policy-limits*`, `projects`,
  `remote-settings*` and `sessions`, and npm `.npm/`, all into the tmpfs, gone at exit. That check did not
  hide `/home/claude`; the namespace probe above covers that. Note: on this host `registry.npmjs.org` and
  `api.anthropic.com` are in `NO_PROXY`, and the same fetch also answered 200 outside the isolation with
  the CA variables unset; `/root/.ccr/README.md` says the proxy re-terminates TLS and tools must trust the
  bundle, so the copy and the probe stay, and the probe is what shows a CA or proxy problem before spend.
  The real `/root/.claude/` holds, besides the credentials, `projects/`, `sessions/`, `backups/`,
  `session-env/`, `rm-guard/`, `shell-snapshots/`, `plugins/`, `skills/`, `cache/` and settings files,
  and `/root/.claude.json` sits beside it; none is reachable inside.
- Ninth review, report metrics (coordinator): spec.md § Interfaces now lists exactly which result fields
  are metrics for `report.mjs --check`, per arm, with the only allowed `null`s (plain `retries`, the two
  cache token counts when the CLI reported none, everything but identity and `status` on `budget_stop`).
  A call with no JSON adds 0 tokens and turns and sets `costEstimated`, so `input`, `output` and `turns`
  are never `null` on a run.
- Spend (the user's decision, brief, 2026-12-01): the driver keeps a running total of recorded
  `total_cost_usd` across all cells and starts no new cell once it reaches $25 (`PHASE4_MAX_TOTAL_USD`,
  default 25); a cell not started gets a `budget_stop` result, which counts for the bar. The per-call caps
  (spec.md § Decisions, Limits) stay as a second guard. Spending above $25 needs the user's say.
  Made exact at the coordinator's review (2026-12-01): a call that left no `total_cost_usd` (killed, no
  JSON) counts at its per-call cap with `costEstimated: true`, and the driver starts a cell only when
  recorded spend + the cell caps of running arm runs + the new cell's cap stays within the limit
  (spec.md § Interfaces, the driver's spend rule).
  Seventh review (2026-12-01): recorded spend is the sum of an append-only ledger,
  `<PHASE4_RUNS>/spend.jsonl` (one line per finished arm run), which `--rejudge` never touches and which also
  catches a `run.json` written outside the driver. An `infra: true` result is redone with `--rejudge <cell>`
  (no model call).
- Eighth review, judge order (coordinator): the judge runs the app's `npm run build` first, records it as
  `fits.build`, then acceptance, workflows, screenshots, typecheck and test, for both arms; the seeded
  generator's gate already runs `npm run build` (`src/backend/build.ts`, `gate("vite build", ...)`), and a
  generated server serves the built `dist/web/` (`src/web/render.ts`). `HOUSE-STACK.md` says `npm start`
  serves the built UI after `npm run build`.
- Eighth review, the user's decisions (brief, last line): there is no `--force` (one run per cell;
  `--rejudge` is the only re-run); the driver starts cells target by target (`todo`, `books`, `contacts`,
  `inventory`, `blog`; within a target plain-haiku, seeded-haiku, plain-opus, seeded-opus), so a binding
  $25 limit drops whole targets evenly across every arm-and-model row.
- Claude Code docs: "Read & Edit deny rules ... don't apply to arbitrary subprocesses that read or write files
  indirectly, like a Python or Node script that opens files itself"; `permissions.blockReadsOutsideWorkingDirectories`
  makes the file tools refuse paths outside the working folders; `dontAsk` denies every call that would
  prompt. docs: https://code.claude.com/docs/en/permissions
- Claude Code docs: on Linux the sandbox "relies on" bubblewrap and socat, and "A `denyRead` entry doesn't
  stop the Read tool." docs: https://code.claude.com/docs/en/sandboxing
- 01 — HOUSE-STACK.md and UI-CONTRACT.md written; src/phase4-docs.test.ts reads every testid (render-stepper.ts testid(), stepper-site data-testid and the `{p}-row-` prefix) and requires its own row in the contract's testid table, and checks PACKAGE and the --ui package.json versions/scripts and the target-specific rule at test time.
- 02 — run-plain.mjs runs the claude CLI in an unshare mount+pid namespace (tmpfs over /home/claude, /tmp, /mnt, PHASE4_RUNS, repo, stepper, a fresh HOME; app/ and the CLI bound back; setpriv drops all caps) after an in-wrapper probe; the CLI signs in from a copy of ~/.claude/.credentials.json plus /home/claude/.claude/remote/.oauth_token put back read-only at its path (the user's answer A2; .session_ingress_token stays out); PHASE4_SIGN_IN_FILE (runner-only) points tests at a dummy.
- 02 — round 1: the fake CLI in src/phase4-plain.test.ts records each error it meets in seen.json's `errors` map instead of swallowing it (floor guard's empty-catch findings).
- 02 — round 2: the wrapper builds an allowlist root (system folders rbind ro=recursive, /dev ro with fresh /dev/shm, ro /proc, fresh tmpfs at /tmp, /var/tmp, /run and HOME), makes it read-only, pivot_roots into it and runs the CLI as uid/gid 65534; sign-in/CA files in the repo, STEPPER_DIR or PHASE4_RUNS, or a sign-in not named .oauth_token, are isolation_unavailable; a plain non-zero exit (not the budget stop) or a signal counts at the cap.
- 02 — round 3: claude.mjs keeps a rolling 16 MiB tail of stdout (cut past 32 MiB) and a cut stdout counts at the per-call cap, estimated; a CA file must be PEM certificates (blank and # lines between, at most 8 MiB) or the run is isolation_unavailable; a cell whose real path leaves PHASE4_RUNS (a symlinked plain/ or <target>/) exits 2 before anything is deleted.
- 02 — round 4: a plain call whose last non-empty stdout line is not a JSON object counts at its per-call cap, estimated; PHASE4_AGENT_MINUTES over 35791 is a usage error (exit 2); the wrapper runs env and setpriv by absolute path from the new root's system folders; reasons printed to the terminal show control characters as \xNN.
- 03 — run-seeded.mjs: the spec by structured output (API_SPEC_JSON_SCHEMA + hooks/actions), validator lines back with --resume, then the stubs the build wrote to the model as {files:[{path,content}]}, only stub paths written; one budget of 3 retries; run.json spec is an absolute path, custom [{path, written}], build.<n>.log kept per generation.
- 03 — round 1: the generator is killed after PHASE4_BUILD_MINUTES (default 20) and the run ends gate_failed with run.json; a printed stub that cannot be read is named in reason and not offered; the unconfined gate running model code (whose output goes back to the model) is a § Risks follow-up, in the 03 Answer.

## Open questions

- None. Spend is settled by the brief (below).
- 04 — judge.mjs judges any app folder with the reference site rendered from the target's spec into <out>/reference/ (both arms), build first; trial/stepper.mjs run takes --site <dir>; infra (stepper refused or no totals line) still writes judge.json and exits 1; acceptance falls back to the printed ok/not ok lines when the file is killed without a TAP summary, and a timed-out child's whole process tree (/proc) is killed.
- 05 — driver.mjs runs the 20 cells resumably: append-only spend.jsonl with catch-up before any decision; recorded + reserved + cap <= PHASE4_MAX_TOTAL_USD, else a budget_stop tail; a runner's exit 2 is a refusal (no ledger line, driver exits 2); a crash with no run.json is arm_failed, infra, at the cap; one driver per PHASE4_RUNS (driver.lock); exports outOfCoverage(). report.mjs builds the tables from METRICS (data), shared by --check. judge.mjs and the seeded generator now give children only the spec's allowlisted environment.
- 05 — round 1: each arm run has a marker, <PHASE4_RUNS>/running/<cell>.json (runner pgid, live pids with /proc start times), kept until its spend is in the ledger; a driver refuses (exit 2) while a dead driver's marked run lives, else counts it from run.json or at the cap with arm_failed; SIGHUP = SIGTERM (exit 129); no arm starts after a failed ledger/result write; lock by link() + rename-aside; catch-up over every <arm>/<target>/<model>/run.json; arm's reason first.
- 06 — the 20 cells ran once ($6.90, no budget_stop, no infra); REPORT-phase4.md: seeded ties plain with Opus and beats it with Haiku at a quarter to a fifth of the cost and time; findings for the fix round: inventory adjust field (`delta` vs `amount`, request silent, contract example `amount`), DELETE 204 not in requests, harness liveness on `/` vs plain-haiku-contacts redirect loop, contract gaps (in-page navigation, dark tokens), custom-file prompt does not show hooks.ts.
