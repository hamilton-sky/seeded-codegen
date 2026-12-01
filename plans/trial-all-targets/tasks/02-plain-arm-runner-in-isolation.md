# Run the plain arm in a folder it cannot see out of

Type: task
Status: open
Blocked by: 01
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/trial-all-targets/acceptance/story_2_run_the_plain_arm_in_isolation.test.mjs
Touches: trial/phase4/run-plain.mjs, trial/phase4/claude.mjs, src/phase4-plain.test.ts

Build spec.md § Story 2. The prompt gives the agent the new `trial/phase4/HOUSE-STACK.md` and the new
`trial/phase4/UI-CONTRACT.md` (both new in ticket 01), so this ticket reads them.

- `trial/phase4/claude.mjs` (new, shared with the seeded runner): the model table (`haiku` →
  `claude-haiku-5-5`, `opus` → `claude-opus-5-5`), the per-call budget caps (spec.md § Decisions, Limits),
  and one function that runs `PHASE4_CLAUDE` (default `claude`) with given args, cwd, env and time limit in
  its own process group, kills the group on timeout, and returns the parsed JSON's `total_cost_usd`, `usage`
  (as `tokens`: `input`, `output`, `cacheRead`, `cacheCreation`), `num_turns`, `subtype`, `is_error`,
  `session_id`, `structured_output`, `result`, plus wall `seconds`, `timedOut` and the stderr tail. Model
  JSON that cannot be parsed is a result, never a throw. A call that left no `total_cost_usd` (killed on
  timeout, no parseable JSON) returns its per-call cap as its cost with `costEstimated: true` (spec.md §
  Interfaces, cost of a run). Also exported: the cell caps the driver reserves (plain $4 opus / $1 haiku;
  seeded 5 x the per-call cap). Optional: a wrapper command placed in front of the CLI (the plain
  runner's isolation).
- `trial/phase4/run-plain.mjs` (new): `<target> <model>`, `--probe`, `--smoke`.
  - Refuse (exit 2, no model call) an unknown target (not a folder under `targets/` with `target.json` and
    `workflows/`), an unknown model, and a `PHASE4_RUNS` whose real path is inside the repo.
  - Recreate `<PHASE4_RUNS>/plain/<target>/<model>/`, copy the panel-frame-ui tarball (`REPO_PFU_TARBALL`
    from `dist/web/vendor.js`) into `app/vendor/`, write the prompt to `prompt.md` beside `app/` (both docs,
    `requests.md`, and the closing lines of `trial/run-plain.sh`: build here, `npm start` must start it,
    do not ask) and pass the same text to the CLI as the argument of `-p`.
  - Isolation, OS level: `<PHASE4_UNSHARE> --mount --pid --fork --mount-proc --propagation private`
    (`PHASE4_UNSHARE` defaults to `unshare`); inside, hide
    `/home/claude`, the whole `PHASE4_RUNS` root (the cell's `app/` bound back at the same path), the host
    `/tmp` (a fresh tmpfs), `/mnt`, and the whole real `HOME`: an allowlist, not a hide list. Before any mount,
    the wrapper opens `$HOME/.claude/.credentials.json` for reading and keeps the descriptor (an open file
    survives the mounts over it, which also covers a test `HOME` under the host `/tmp`); after hiding, it
    mounts a fresh tmpfs at the path `HOME` names (created if missing), creates `.claude/` in it and writes
    the descriptor's contents to a new `.claude/.credentials.json` (mode 600), then closes it. A missing or
    unreadable credentials file is `isolation_unavailable`. The CA files the same way: for each of
    `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`, `CURL_CA_BUNDLE` that is set and names a file under a path the
    wrapper hides, open it before the mounts, write it after them to the same path (parent folders
    created), and bind-mount it read-only onto itself; a file in a reachable system folder needs nothing;
    a missing or unreadable one is `isolation_unavailable`. On this host that is one file,
    `/root/.ccr/ca-bundle.crt`, landing in the fresh `HOME` (spec.md § Interfaces, reachable paths). Nothing else of the real
    `HOME` is copied: a host check (map.md) showed that one file signs the CLI in. Keep the binary
    `PHASE4_CLAUDE` names visible; then drop every capability with `setpriv --bounding-set=-all
    --inh-caps=-all --no-new-privs` and exec the CLI with cwd `app/`. A path with characters the wrapper
    cannot quote safely is refused.
  - Isolation, tool level: `--permission-mode dontAsk`; `--tools` without WebFetch and WebSearch;
    `--allowedTools` as `trial/run-plain.sh` (no `git`); `--settings` with
    `permissions.blockReadsOutsideWorkingDirectories: true`; `--strict-mcp-config`; no user, project or
    local settings; `--max-turns 200`; `--max-budget-usd` from the cap table; `--output-format json`. The
    child env is exactly the allowlist in spec.md § Interfaces (`PATH`, `HOME`, `LANG`, `TERM`, `HTTPS_PROXY`, `https_proxy`, `NO_PROXY`, `no_proxy`, `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`, `CURL_CA_BUNDLE`, `ANTHROPIC_BASE_URL`, `npm_config_https_proxy`, `npm_config_noproxy`; not `NPM_CONFIG_USERCONFIG`, whose file would be in the hidden `HOME`), each passed only when set in
    the parent; nothing else (no `CLAUDE_*`, memory or MCP variables). The visible paths, the bound
    `PHASE4_CLAUDE` file and where a CLI may write are as spec.md § Interfaces says.
  - Before the agent, the probe below runs inside the very same wrapper. When the wrapper cannot be set up
    (for example `PHASE4_UNSHARE=/nonexistent/unshare`) or the probe sees anything it must not, the agent is
    not started: `run.json` gets status `isolation_unavailable` and the error, and the runner exits 0. A
    `PHASE4_UNSHARE` that does not really isolate therefore fails closed.
  - Time limit `PHASE4_AGENT_MINUTES` (default 25, fractions allowed); write `run.json` (spec.md §
    Interfaces, including `startedAt`, `subtype`, `isError`, `calls`, `costUsd` and `costEstimated`) with status `ok`, `timeout`, `budget` (subtype
    `error_max_budget_usd`; the CLI exits 1 but its JSON is still read), `model_error` or
    `isolation_unavailable`; print `plain <target> <model>: <status> cost=<usd> seconds=<n>`.
  - `--probe`: in a fresh temporary folder laid out like a cell (never under `PHASE4_RUNS`), the same wrapper
    around a probe script instead of the CLI; it fails naming each thing it could
    see or do (repo file, stepper checkout, a sibling cell's file, anything of the real `HOME` (the real
    `~/.claude/` folders such as `projects/` and `sessions/`, and `~/.claude.json`, read at their real paths),
    any entry in `HOME` other than the new copy of `.claude/.credentials.json`, a host `/tmp` marker, `umount` of a hidden
    folder, `/proc/1/root` reaching the repo or the real `HOME`) and passes only when its own folder is
    writable and the new `HOME/.claude/.credentials.json` copy is readable. Then the TLS request of spec.md
    § Interfaces, "The probe's TLS request": node, same wrapper and environment, `fetch(PHASE4_PROBE_URL)`
    (default `https://registry.npmjs.org/`), with `NODE_USE_ENV_PROXY=1` and empty `NO_PROXY`/`no_proxy`
    for that process when a proxy variable is set; a non-2xx answer, an error or 30 seconds fails the
    probe with the error. Prints `isolation: ok`.
  - `--smoke`: one real haiku call in the isolation, in a fresh temporary folder (never under
    `PHASE4_RUNS`), asking for a one-line file;
    prints `smoke: ok cost=<usd>` when the file exists and the JSON has a cost.
- `src/phase4-plain.test.ts` (new), with a fake CLI through `PHASE4_CLAUDE` that records its args, env names,
  cwd and stdin/prompt, tries each forbidden read, writes a file in its folder and prints a canned result:
  run.json fields and the printed line; the prompt holds `requests.md` and both documents and nothing else
  from the repo; no forbidden read succeeded; with the parent's `HOME` set to a temporary folder holding
  a new dummy `.claude/.credentials.json`, a `.claude/projects/marker`, a `.claude/sessions/marker` and a
  `.claude.json`, the fake lists its whole new `HOME` as exactly `.claude/.credentials.json` with the dummy's
  contents and cannot read the markers or `.claude.json` at their real paths, and the dummy and markers
  are unchanged on the host afterwards; a poisoned variable in the parent env does not reach it; the
  flags above are passed and the prompt is the `-p` argument; the tarball is in `app/vendor/`;
  `PHASE4_RUNS` inside the repo exits 2 with no call; `PHASE4_UNSHARE=/nonexistent/unshare` gives
  `isolation_unavailable` with no call; a fake that prints `"subtype": "error_max_budget_usd"` and exits 1
  gives `budget` with its cost and `costEstimated` false; a fake that prints nothing gives `model_error`
  with `costUsd` equal to the per-call cap and `costEstimated` true; a fake that sleeps past a tiny `PHASE4_AGENT_MINUTES` gives `timeout` and
  leaves no process and records the per-call cap with `costEstimated` true; `isolation_unavailable` records
  `costUsd` 0 and `costEstimated` false; tokens: a fake whose `usage` lacks the cache keys gives
  `tokens.cacheRead` and `cacheCreation` `null` with `input`/`output` numbers, a fake that prints nothing
  gives `input` 0, `output` 0, `turns` 0, and `retries` is `null` on every plain `run.json`; every test
  uses a temporary `PHASE4_RUNS`.
  The TLS request, with no network: the test file makes a self-signed certificate for `127.0.0.1` with
  `openssl req -x509` in its temporary folder (under the host `/tmp`, so hidden inside), serves HTTPS
  from it on a free loopback port, and every plain-runner test runs with `PHASE4_PROBE_URL` pointing there,
  `NODE_EXTRA_CA_CERTS` naming that certificate and no `HTTPS_PROXY`/`https_proxy`. Cases: the probe
  passes (which shows the hidden CA file was copied in, read-only: the fake CLI's attempt to append to it
  fails); with `NODE_EXTRA_CA_CERTS` unset the run is `isolation_unavailable`, its `reason` names the TLS
  failure and the fake CLI is never called; with `NODE_EXTRA_CA_CERTS` naming a missing file, the same;
  with `PHASE4_PROBE_URL` answering 503, the same. No unit test reaches the network.

## Not in this ticket

- Judging the app the agent built: ticket 04.
- Running every cell and resuming: ticket 05.
- Confining the plain app's code when the judge starts it: not done (spec.md § Risks).

## Done when

- `npm run build --silent && node --test dist/phase4-plain.test.js` prints `# fail 0`.
- `node trial/phase4/run-plain.mjs --probe` prints `isolation: ok` (its TLS request reaches
  `https://registry.npmjs.org/` through this host's proxy, so it needs the network).
- `node trial/phase4/run-plain.mjs --smoke` prints `smoke: ok` (a real call, about a cent, in a temporary
  folder: nothing lands under `PHASE4_RUNS`).

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test dist/phase4-plain.test.js
prints # fail 0
$ node trial/phase4/run-plain.mjs --probe
prints isolation: ok
needs the network through this host's proxy
$ node trial/phase4/run-plain.mjs --smoke
prints smoke: ok
needs the claude CLI signed in, a model and the network
```

## Reference

- spec.md § Story 2, § Decisions (keeping the plain agent out, limits), § Interfaces, § Risks
- map.md § Decisions so far (the namespace probe, the two Claude Code docs pages)
- `trial/run-plain.sh`, `trial/run-seeded.mjs` (CLI flags and JSON fields, read-only)

## Answer
