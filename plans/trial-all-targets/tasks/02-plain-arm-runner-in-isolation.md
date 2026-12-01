# Run the plain arm in a folder it cannot see out of

Type: task
Status: resolved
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
- A result line forged in the instant between the CLI's own result and its exit: not closed beyond the
  last-line read and the cap rule (spec.md § Risks, a forged result line).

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
- spec.md § Interfaces, "What a CLI sees inside the isolation", as repaired after the user's answers (12:17
  and 12:28 UTC) and review round 2: the root is an allowlist; the tree is read-only except `app/` and fresh
  tmpfs at `HOME`, `/tmp`, `/var/tmp`, `/dev/shm` and `/run`; the CLI runs as uid 65534 with no capabilities;
  the sign-in file `/home/claude/.claude/remote/.oauth_token` and the runner-only `PHASE4_SIGN_IN_FILE`; "What
  is refused" for sign-in and CA files; what the probe fails on. Also "Cost of a run" (a plain CLI that exits
  non-zero or is ended by a signal counts at its cap, except the budget stop), the ticket 02 rows of § Edge
  cases, and § Risks (auth, a forged result line). Where a bullet above says otherwise (a list of hidden
  folders, `setpriv` without `--reuid`, one file signing the CLI in), the spec wins.
- map.md § Decisions so far (the namespace probe, the two Claude Code docs pages)
- `trial/run-plain.sh`, `trial/run-seeded.mjs` (CLI flags and JSON fields, read-only)

## Answer

**Round 4 fixes** (auto, from cdf9a20, after review round 2 of the repaired plan; failing test 0d69580). This round
fixes all four findings of the last `## Review findings`.

- **Built:**
  - `trial/phase4/run-plain.mjs`:
    - `endsWithJsonObject(stdout)` is new. `callCli` now counts a call at its per-call cap, with `costEstimated:
      true`, when the last non-empty line of stdout is not a JSON object. That is on top of the existing rules
      (a timeout, a signal, a non-zero exit other than the budget stop). It reads only the text after the last
      newline of the trimmed stdout, so a 32 MiB tail costs nothing to check.
    - `settings()` refuses a `PHASE4_AGENT_MINUTES` above 35791 (Node's longest timer is 2^31-1 ms). That is a
      usage error, exit 2, naming the variable, and it happens before anything is written. `--probe` and `--smoke`
      read the same settings, so they refuse it too.
    - The wrapper's last lines now look up `env` and `setpriv` with `command -v` under the system `PATH`
      (`/usr/sbin:/usr/bin:/sbin:/bin`). That happens after `pivot_root`, so the lookup lands in the new root's
      read-only system folders. Each result must be an absolute path, or the wrapper fails (exit 97, so
      `isolation_unavailable`). The wrapper then restores the caller's `PATH` and runs `exec "$ENV" ...
      "$SETPRIV" ... -- "$@"`. The program still gets the caller's `PATH`, exported exactly when it was before.
      The probe and the CLI pass through this same line.
    - `printable()` is new. It shows every control character except newline (C0, DEL and C1) as `\xNN`. It is
      applied to the reason `runCell` prints on stderr, and to the failure lines of `--probe` and `--smoke`.
      `run.json` keeps the text as it was, since JSON escapes it.
  - `src/phase4-plain.test.ts`: 38 tests, up from 34.
    - The fake has a new mode, `dangling`: a forged line, then `x` with no newline, then the CLI's own line, exit 0.
      It also takes a `name`. It now refuses (exit 98, naming its uid) to run with anything but `-p` first, which
      means it was run in place of a wrapper tool.
    - The four new tests:
      - dangling counts at the $1 cap, estimated;
      - minutes `35792` and `1e9` exit 2 naming the variable, with no `run.json` and no call, while `35791` passes
        `--probe`;
      - a fake named `setpriv`, then one named `env`, sits in the first folder of the caller's `PATH`. It runs as
        the CLI (`-p` first, uid 65534) and gets that `PATH`;
      - a `result` holding OSC, CSI, CR, C1 CSI, TAB and NUL reaches stderr escaped, and is kept whole in `run.json`.

    At 0d69580 all four failed against the old runner, each for its own reason:
    - dangling: cost `0.0001 !== 1`;
    - minutes: `TimeoutOverflowWarning`, then `timeout` and exit 0 instead of 2;
    - PATH: `isolation_unavailable`, "fake-claude: run in place of a wrapper tool, as uid 0, argv
      ["--reuid","65534",...]". Old `setpriv` lookup went through the caller's `PATH`, as root;
    - control characters: the raw characters reached stderr (`doesNotMatch`).
  - `trial/phase4/claude.mjs`: unchanged.
- **Proof** (each run fresh, after the last edit):
  - Done when 1: `npm run build --silent && node --test dist/phase4-plain.test.js` exited 0 and printed `# tests
    38`, `# pass 38`, `# fail 0`.
  - Done when 2: `node trial/phase4/run-plain.mjs --probe` printed `isolation: ok` and exited 0, using this host's
    environment and proxy. The probe goes through the changed exec line (`"$ENV" ... "$SETPRIV"`), so this also
    shows the system lookup works on this host. `/home/claude/trial-phase4` still does not exist.
  - Done when 3: not re-run, as the conductor said. The wrapper's change is the lookup of two tools, which the
    probe above and all 38 unit tests pass through. The last `--smoke`, in round 2, printed `smoke: ok
    cost=0.00088038`. The new cost rule does not touch a real CLI result: the CLI ends its output with its JSON
    line, and `--smoke` already required `!costEstimated`.
  - Acceptance: `story_2_run_the_plain_arm_in_isolation.test.mjs` gave `# pass 14`, `# fail 0`. The plain cases of
    `edge_cases.test.mjs` (`--test-name-pattern=plain`) gave `# pass 2`, `# fail 0`.
- **Decisions:**
  - Finding 1: I used the conductor's strict rule: in the plain arm, a last non-empty stdout line that is not a
    JSON object means the cap, estimated. It applies only to cost. Status, tokens and turns still come from the
    last line that parses, as for the other cap rules. `parseCliJson` in the shared `claude.mjs` is unchanged, so
    the seeded runner (03) is not affected.
  - Finding 3: I kept `PATH=$P0` and called the two tools by absolute path. The other way, `env PATH="$P0"
    setpriv`, would have `env` look up `setpriv` through the new `PATH`, which is the same hole. It would also
    export a `PATH` the caller never set: dash's default `PATH` is not exported (`env -i /bin/sh -c env` shows
    none).
  - Finding 4: I used `\xNN` rather than `?`, so a reason stays readable and shows what was there. Tab is escaped
    too, because the finding says every control character except newline.
- **Shortcuts taken:** none new. With a spoiled last line, tokens and turns may come from a forged line. Only the
  cost is held to the cap, which is what the spend limit reads.
- **Review fixes:**
  - 1 (major, a spoiled last line): fixed with the strict rule. The dangling test holds it.
  - 2 (minor, timer overflow): fixed. It is refused as a usage error, and the minutes test holds it.
  - 3 (minor, wrapper tools through the caller's `PATH`): fixed. The `PATH` test holds it for both tools.
  - 4 (minor, raw agent text on the terminal): fixed. The control-character test holds it.
- **Spec clauses to carry** (not edited here, as the conductor said):
  - spec.md § Interfaces, "Cost of a run": add "In the plain arm, a call whose last non-empty stdout line is not a
    JSON object also counts at its per-call cap with `costEstimated: true`; status, tokens and turns are still
    read from the last line that parses."
  - Where spec.md describes `PHASE4_AGENT_MINUTES`, it could add that a value over 35791 minutes is a usage error
    (exit 2).
- **For later tickets:** 05 (driver): a `PHASE4_AGENT_MINUTES` over 35791 makes `run-plain.mjs` exit 2 before any
  cell is written. 03 (seeded) shares `runClaude` and does not get the last-line rule unless it adds one.

**Round 3 fixes** (auto, from 8c8e1da, after review round 1 of the repaired plan; failing test 5e2dfba). As the
conductor asked, this round fixes findings 1, 4 and 5. Minors 2 and 3 are spec § Risks wording, and the conductor
carries them to follow-ups.

- **Built:**
  - `trial/phase4/claude.mjs`: `spawnGroup` no longer keeps the first 256 MiB of stdout and drops the rest. Once
    stdout passes 32 MiB, it keeps the last 16 MiB (`STDOUT_KEEP`), the way stderr keeps its tail, and reports
    `stdoutCut: true`. `runClaude` ignores the JSON's `total_cost_usd` when stdout was cut, so the call counts at its
    per-call cap with `costEstimated: true`. Tokens, turns and status are still read from the last line that parses,
    which is the CLI's own result. `runClaude` also returns `stdoutCut`.
  - `trial/phase4/run-plain.mjs`:
    - A new `notPemCertificates()` rule for CA files. Each CA file a variable names must be PEM certificates: at
      least one `CERTIFICATE` block, every block parsing as a `crypto.X509Certificate`, nothing between blocks but
      blank lines and `#` comment lines, and at most 8 MiB. It runs in `isolationPlan` after the repo,
      `STEPPER_DIR` and `PHASE4_RUNS` refusal and before the put-back. A failure is `isolation_unavailable`, with a
      reason that names the file, the rule and the line. Because `isolationPlan` is shared, `--probe` and `--smoke`
      apply it too.
    - `runCell` resolves the cell's path, `<runs>/plain/<target>/<model>`, through symlinks before `makeCell`
      deletes or writes anything. It does so again for `app/` once that exists. If either real path is not inside
      `realpath(PHASE4_RUNS)`, the run exits 2 with a message naming the path, its real path and `PHASE4_RUNS`. That
      is the same exit as a refused `PHASE4_RUNS`.
  - `src/phase4-plain.test.ts`: 34 tests, up from 30. The fake has a new `flood` mode: 40 MiB of filler, a forged
    line, then the CLI's own line, exit 0. New tests:
    - the stdout tail: status `ok`, turns 7 and the JSON's tokens, cost at the $1 cap, estimated;
    - a CA file that is not PEM: a token file, a certificate followed by a `secret=` line, a `CERTIFICATE` block that
      does not parse, and a `PRIVATE KEY` block, each refused naming the file with no call; the token and the
      smuggled file are also refused through `SSL_CERT_FILE` and `CURL_CA_BUNDLE`;
    - a bundle with `#` comments and blank lines around its certificate is still accepted (`ok`);
    - a symlinked `plain/` and a symlinked `plain/todo/` pointing outside `PHASE4_RUNS`: exit 2 naming the rule,
      the folder outside keeps its `keep.txt` and gets nothing new, and the CLI is never called.

    At 5e2dfba, three of the four failed against the old code, each for the reason it targets. The stdout test got
    cost 0.37 where 1 was expected. The PEM test got a TLS failure that did not name the file. The symlink test got
    exit 0 where 2 was expected. The comment-bundle test passed, as intended: it guards against refusing too much.
- **Proof** (each run fresh, after the last edit):
  - Done when 1: `npm run build --silent && node --test dist/phase4-plain.test.js` gave `# tests 34`, `# pass 34`,
    `# fail 0`, exit 0.
  - Done when 2: `node trial/phase4/run-plain.mjs --probe` printed `isolation: ok` and exited 0. That run used this
    host's environment, so it also shows that the host's CA bundle (121 certificates, no other lines) passes the
    new PEM rule. `/home/claude/trial-phase4` still does not exist.
  - Done when 3: not re-run. As the conductor said, `--smoke` is needed only when the wrapper changes, and
    `wrapper()` is unchanged. The last run, in round 2, printed `smoke: ok cost=0.00088038`. This round changes two
    things that `--smoke` also passes through. The PEM rule in `isolationPlan` is covered by the `--probe` above
    with the same host CA. The stdout tail changes nothing for an answer under 32 MiB.
  - Acceptance: `story_2_run_the_plain_arm_in_isolation.test.mjs` gave `# pass 14`, `# fail 0`. The two CA edge
    cases in `edge_cases.test.mjs` gave `# pass 2`, `# fail 0`.
- **Decisions:**
  - I did both fixes the finding offers, the rolling tail and the cut counted at the cap. The tail keeps the CLI's
    own last line, so status, tokens and turns are right. The cap covers the cost, because a cut stdout means
    someone wrote far more than any CLI result, and its JSON cannot be trusted for spend.
  - I keep 16 MiB, trimmed at 32 MiB, rather than 256 MiB. A rolling tail of 256 MiB would have to grow a string
    to 512 MiB, which is about V8's limit. A CLI result line is kilobytes, so 16 MiB leaves plenty of room.
  - On PEM, text between blocks may only be blank lines or `#` lines. Arbitrary text would let a certificate carry
    a secret line along with it. The test bundle with comments shows that ordinary commented bundles still pass,
    and system bundles such as Debian's are pure PEM. The rule applies to every CA variable, including a file in a
    system folder, which keeps it simple. The 8 MiB cap keeps a huge named file from being read into memory.
  - A cell outside `PHASE4_RUNS` is exit 2, not `isolation_unavailable`. `run.json` would itself land outside
    `PHASE4_RUNS`, and the check runs before anything is written, as for a refused `PHASE4_RUNS`. It runs before
    `rmSync`, because the old code would have deleted the folder behind the symlink.
- **Shortcuts taken:**
  - A dangling symlink at `plain/` or `<target>/` is not refused cleanly. `realPathOf` walks past a path that does
    not exist, and `mkdirSync` then throws, so the runner exits 1 with the error. Nothing is deleted or written
    outside in that case. A per-component `lstat` would close it, but nobody makes such a link by accident.
  - The PEM rule does not stop a real certificate from being smuggled. It is public data, so there is nothing to
    stop.
- **Review fixes:**
  - 1 (major, stdout cut at its first 256 MiB): fixed with a rolling tail and the cap for a cut stdout. The flood
    test holds it.
  - 2 (minor, spec § Risks: a dumpable CLI): not changed here, per the conductor; it goes to follow-ups.
  - 3 (minor, spec § Risks: a shared network namespace): not changed here, per the conductor; it goes to
    follow-ups.
  - 4 (minor, a CA file may be any host file): fixed with the PEM rule. The not-PEM test holds it.
  - 5 (minor, realpath(app) inside realpath(runs)): fixed before `makeCell` and after it. The symlink test holds it.
- **For later tickets:** 03 (run-seeded) shares `runClaude`. A seeded call whose stdout passes 32 MiB now counts at
  its per-call cap with `costEstimated: true`, and `stdoutCut` is on the result if the seeded runner wants to say
  so. 05: a cell whose `plain/` or `<target>/` is a symlink out of `PHASE4_RUNS` exits 2, which the driver should
  treat like a refused `PHASE4_RUNS`.

**Round 2 fixes** (auto, from 6dd0f61, after review round 2 and the plan repair in 6dd0f61; failing test 7ef7085).

- **Built:**
  - `trial/phase4/run-plain.mjs`. The wrapper no longer hides folders under tmpfs mounts. It builds a new root on a
    tmpfs staged over the old root's `/tmp`, then makes that root read-only, runs `pivot_root . .` and detaches the
    old root with `umount -l .`. The new root holds:
    - the system folders `/usr`, `/etc` and `/opt`, each bound with `mount --rbind -o ro=recursive`, so
      `/opt/claude-code`, `/opt/rclone` and `/opt/env-runner` are read-only too;
    - `/bin`, `/sbin`, `/lib` and `/lib64` made again as the same symlinks;
    - `/dev`, bound read-only and not recursively, with `/dev/pts` bound read-only and a fresh tmpfs at `/dev/shm`;
    - a read-only `/proc`;
    - fresh tmpfs at `/tmp`, `/var/tmp`, `/run` and `HOME`, each chowned to 65534;
    - the credentials copy, and the CA and sign-in files written back and chowned to 65534;
    - the CLI and `app/` bound back, with `chown -R 65534:65534` on `app/`.

    The CLI and the probe then run under `setpriv --reuid 65534 --regid 65534 --clear-groups --bounding-set=-all
    --inh-caps=-all --no-new-privs`. The wrapper's own commands use `PATH=/usr/sbin:/usr/bin:/sbin:/bin`, and the
    CLI gets its own `PATH` back.
  - The isolation plan now refuses some sign-in and CA files: a sign-in file not named `.oauth_token` (checked on the
    named path and on the real path), and a sign-in or CA file whose named or real path lies in the repo, `STEPPER_DIR`
    or the `PHASE4_RUNS` root. The run is then `isolation_unavailable`, with a `reason` that names the file and the
    rule. `--probe` exits 1 naming it.
  - The probe now walks `/` from the inside. It fails on any entry that is neither kept nor on the way to something
    kept, and the fresh tmpfs folders may hold only the way to `app/`, the CLI or a put-back file. That one walk
    replaces the three earlier ones (HOME, `PHASE4_RUNS`, hidden folders). The probe also fails on:
    - a non-empty `/dev/shm`;
    - any `rw` mount other than `app/`, `/tmp`, `/var/tmp`, `/run`, `/dev/shm` and `HOME`, or one of those that is
      missing or not `rw`;
    - a `/` that is not `ro`;
    - a file it could create in `/`, `/usr`, `/etc` or `/opt`, or an append it could open on the CLI;
    - a write to `/var/tmp` or `/dev/shm` that fails, or that the runner finds on the host afterwards;
    - `Uid` or `Gid` other than 65534, or any supplementary group.

    The host-side forbidden list now also takes in the host's top-level entries and those of `/var`, `/run` and
    `/dev/shm`, with markers in `/tmp`, `/var/tmp` and `/dev/shm`.
  - `callCli` applies the cost rule of spec.md § Interfaces, "Cost of a run". A timeout, a signal, or a non-zero exit
    other than exit 1 with `error_max_budget_usd` counts at the per-call cap, with `costEstimated: true`. Tokens and
    turns are still read from the JSON. `--smoke` gets the same rule.
  - `src/phase4-plain.test.ts`: 30 tests, up from 20. The fake now records mount options, `Uid`/`Gid`/`Groups`,
    writes to `/`, `/usr`, `/etc`, `/opt` and its own file, and writes to `/var/tmp`, `/dev/shm` and `/run`. It has
    three new modes: `exit2`, `forged` and `jsonhang`. New tests:
    - the root allowlist (`/`, `/var`, `/var/tmp`, `/run`, `/dev/shm`, `/home`);
    - read-only everywhere else, uid 65534, and `app/` on the host owned by 65534;
    - a success JSON with exit 2, a forged earlier line, and a JSON printed before a timeout kill;
    - the refusals: a bad name, inside `PHASE4_RUNS`, inside `STEPPER_DIR`, a symlink into the repo, and `--probe`
      exiting 1.

    The `is_error` test now expects the cap (spec change). The tmpfs list in test 4 now names `/tmp`, `/var/tmp`,
    `/run`, `/dev/shm` and `HOME`. All 11 changed or new tests failed against the old runner at 7ef7085. Test 27
    failed only because its reason did not name the file.
  - `trial/phase4/claude.mjs`: unchanged.
- **Proof** (each run fresh, after the last edit):
  - Done when 1: `npm run build --silent && node --test dist/phase4-plain.test.js` gave `# tests 30`, `# pass 30`,
    `# fail 0`, exit 0.
  - Done when 2: `node trial/phase4/run-plain.mjs --probe` printed `isolation: ok` and exited 0. That used this host's
    environment: `HOME=/root`, the CA bundle in `HOME`, the default `.oauth_token`, and the TLS request through the
    proxy.
  - Done when 3: `node trial/phase4/run-plain.mjs --smoke` printed `smoke: ok cost=0.00088038` and exited 0. That was
    the one approved re-run, and it shows the CLI signs in and writes as uid 65534 in the read-only allowlist root
    with a fresh `/run`. `/home/claude/trial-phase4` still does not exist.
  - Acceptance: `story_2_run_the_plain_arm_in_isolation.test.mjs` gave `# pass 14`, `# fail 0`. In
    `edge_cases.test.mjs`, every plain-runner case passes. The 22 failures there come from `run-seeded.mjs`, the
    judge and the driver (tickets 03 to 05). A direct check of the plain halves of the `iserror` and `budget` edge
    cases gave `model_error 1 true` and `budget 1.01 false`.
- **Decisions:**
  - I used `pivot_root` rather than `chroot`. After `umount -l` the old root is gone from the namespace, not just out
    of view, so neither `/proc/1/root` nor a stray descriptor can lead back to it. The stage is a tmpfs over the old
    `/tmp`. It needs no folder of its own, and it leaves with the old root.
  - `/dev` is bound non-recursively, and only `/dev/pts` is bound back. On this host, `--rbind -o ro=recursive /dev`
    left the stacked `/dev/shm` and `/dev/pts` read-write. A non-recursive bind also leaves out any other submount a
    host may have. A pty still opens as uid 65534, which I checked in a throwaway namespace.
  - `/proc` is mounted `ro`, so the tree really is read-only outside the writable set. node, a pty and
    `claude --version` all worked that way as uid 65534 in a throwaway namespace, and so did the real `--smoke`.
  - CA copies are mode 644 and owned by 65534. The sign-in copy is 600 in folders of mode 700, all owned by 65534,
    and it is made before any other put-back, so 65534 can always traverse the folders on its way.
  - The refusal also looks at the named path, not only the real path. A symlink inside `PHASE4_RUNS` would otherwise
    put a file into the cell's chain.
  - `HOME` is normalised with `resolve()`, and refused when it lies in a system folder. A tmpfs cannot be mounted
    inside a read-only bind.
- **Shortcuts taken:**
  - `forbiddenPaths` still samples at most 200 entries per host folder. The walk from `/` is the complete check;
    the sample is a second look.
  - I did not mutation-test the probe against a deliberately weakened wrapper (see learnings: the classifier denies
    it). The unit tests read the mounts, ids and writes from a fake CLI instead.
- **Review fixes:**
  - 1 (blocker, root rw and uid 0): fixed as described above. Tests 24 and 25 hold it, and the probe now fails on
    any such write or `rw` mount.
  - 2 (major, a hide list): fixed. The root is an allowlist, test 24 lists it, and the probe walks it.
  - 3 (major, `PHASE4_SIGN_IN_FILE` and CA files): fixed as spec.md's "What is refused" says. Tests 26 to 30 hold
    it.
  - 4 (spec): done by the conductor in 6dd0f61, as the prompt said, so nothing here.
  - 5 (minor, a forged result line): the CLI now runs as uid 65534. The runner reads the last line that parses, and
    applies the cap rule for a non-zero exit or a signal. Tests 14 to 17 hold it.
- **For later tickets:** a plain `app/` on the host belongs to uid 65534 after a run. The judge (04) runs as root, so
  it can read and build there, and `npm run build` in it as root works. Do not run the judge as a different
  unprivileged uid. 05 and 06: a plain `model_error` with a non-zero exit is now `costEstimated: true` at the cap,
  even when the CLI printed a cost.

**Round 1 fixes** (auto, from fd34569, after the floor guard's send-back).

- **Built:** `src/phase4-plain.test.ts` only, in the fake CLI's source and the `Seen` type. No runner code changed.
- **Review fixes:**
  - floor guard, the seven `empty-catch` findings: every one now records what happened, in a new `errors` object
    in the `seen.json` the fake writes (`errors: Record<string, string>` on `Seen`). A one-line helper,
    `note(what, e)`, stores the error code (or `String(e)` when there is no code) under a key that names the
    attempt. The keys are `mounts` (reading `/proc/self/mounts`), `cred` and `credMode` (the copied
    `.credentials.json`), `read <path>` (each forbidden read; `seen.reads[path]` stays `false`), `appFile <name>`
    (listing `app/` at start), `signInMode` (stat of the sign-in copy; `signIn.mode` stays `null`) and `caps`
    (reading `/proc/self/status`). The values the assertions read are unchanged, so no expectation moved. There is
    no `Floor: allow` line.
  - I left three catches in the file alone. None was flagged, and none is empty. The `walk` in the fake does
    `catch { return; }`: an unreadable `HOME` still fails the exact `homeFiles` assertion. The write loop does
    `catch { seen.wrote[where] = false; }`. `processesWith` does `catch { /* gone */ }`: a process that exited
    between `readdir` and `read` is not an error.
- **Proof** (each command run fresh after the edit):
  - Done when 1: `npm run build --silent && node --test dist/phase4-plain.test.js` gave `# tests 20`, `# pass 20`,
    `# fail 0`, exit 0.
  - Done when 2: `node trial/phase4/run-plain.mjs --probe` printed `isolation: ok`, exit 0.
  - Done when 3: `node trial/phase4/run-plain.mjs --smoke` printed `smoke: ok cost=0.0008990600000000001`, exit 0.
    This was the one re-run the user approved on 2026-12-01. `/home/claude/trial-phase4` still does not exist.
- **Decisions:** the errors go in their own map rather than into the fields themselves (for example `cred =
  'unreadable: ENOENT'`). That way the fields the tests compare (`cred`, `credMode`, `signIn.mode`, `reads`) keep
  their types and meanings.
- **Shortcuts taken:** none.
- **For later tickets:** nothing new.

Attempt 3 (auto, from 0e7f815; failing test 53d48fe). The runner, the wrapper and the probe are the ones committed
in attempts 1 and 2 (see the Attempt notes below). This attempt changes only which file under `/home/claude` is put
back, following the user's answer A2.

**The file that signs in: `/home/claude/.claude/remote/.oauth_token`, alone.** Put back read-only at that path,
mode 600, in folders of mode 700. `.session_ingress_token` is not needed and is not put back (A3 was not used).
These two are the only things inside the isolation from the real `HOME` or `/home/claude`:
`$HOME/.claude/.credentials.json` (copied into the fresh `HOME`) and `/home/claude/.claude/remote/.oauth_token`.
Please carry this into spec.md § Interfaces ("Reachable paths"), together with the runner-only variable
`PHASE4_SIGN_IN_FILE` described under Decisions. I never printed, copied or logged either token file's contents.

- **Built:**
  - `trial/phase4/run-plain.mjs`: `DEFAULT_SIGN_IN = "/home/claude/.claude/remote/.oauth_token"` replaces the
    attempt-2 hook on `CLAUDE_SESSION_INGRESS_TOKEN_FILE`. The runner no longer reads that variable, so the
    session-ingress token cannot get in through it. `PHASE4_SIGN_IN_FILE` (read by the runner, never passed
    inside) names another file instead. The put-back itself is unchanged from attempt 2: the file is opened before
    the mounts, written after them under umask 077, bind-mounted read-only, and checked readable by the probe. The
    probe's hidden-folder walk fails on anything else in `/home/claude`.
  - `src/phase4-plain.test.ts`: the sign-in tests now use `PHASE4_SIGN_IN_FILE`, with a dummy `.oauth_token` under
    the host `/tmp`. Every other test gets its own dummy too, so the unit tests never copy the host's real token into
    a fake's isolation. There is one new test (no. 19). With the variable unset and `CLAUDE_SESSION_INGRESS_TOKEN_FILE`
    naming the ingress token, it lists names only, never contents. Inside, `/home/claude/.claude/remote` holds
    exactly `.oauth_token` (or is absent when the host has none), `/home/claude/.claude` holds only `remote`, and
    `/home/claude` holds only `.claude`. Neither variable is passed. Under the old runner it failed with
    `['.session_ingress_token']` against `['.oauth_token']`. Under the old runner, tests 17 and 18 also failed:
    17 got `unreadable: ENOENT`, and 18 gave `ok` instead of `isolation_unavailable`.
- **Proof** (each run fresh after the last edit):
  - Done when 1: `npm run build --silent && node --test dist/phase4-plain.test.js` gave `# tests 20`, `# pass 20`,
    `# fail 0`, exit 0.
  - Done when 2: `node trial/phase4/run-plain.mjs --probe` printed `isolation: ok` and exited 0. That run used this
    host's own environment, with `CLAUDE_SESSION_INGRESS_TOKEN_FILE` still set and now ignored. The TLS request went
    to `https://registry.npmjs.org/` through the proxy.
  - Done when 3: `node trial/phase4/run-plain.mjs --smoke` printed `smoke: ok cost=0.00087956` and exited 0.
    Afterwards `/home/claude/trial-phase4` (the default `PHASE4_RUNS`) still did not exist.
  - Before changing any code, I ran one approved experiment: `--smoke` on the committed runner with
    `CLAUDE_SESSION_INGRESS_TOKEN_FILE=/home/claude/.claude/remote/.oauth_token`, which puts back `.oauth_token`
    alone. It answered `smoke: ok cost=0.00087956`, which settled one file against two.
  - Acceptance: `node --test plans/trial-all-targets/acceptance/story_2_run_the_plain_arm_in_isolation.test.mjs`
    gave `# pass 14`, `# fail 0`.
- **Decisions:**
  - The path is a constant. The CLI binary hard-codes the folder (`var T="/home/claude/.claude/remote"`, then
    `.oauth_token`, `.api_key`, `.session_ingress_token`), so the runner names the same path. That matches attempt
    2's A2 option.
  - `PHASE4_SIGN_IN_FILE` exists so tests can use a dummy. Without it, every unit and acceptance run would copy the
    real token into a fake CLI's namespace. An empty value means the default, as with the other `PHASE4_*`
    variables.
  - When the variable is set, a missing or unreadable file is `isolation_unavailable`, naming the file (test 18).
    The default file is put back only when it exists: on a host where the CLI signs in from
    `~/.claude/.credentials.json` alone, the runner still works, and a CLI that cannot sign in shows up as
    `Not logged in` at cost 0 in `--smoke` before any cell runs.
- **Shortcuts taken:** the case where the default is absent (skipped) has no unit test, because testing it would
  mean moving the host's real token. That needs a host without the file, or a second override knob, and it is not
  worth one.
- **For later tickets:** 05 and 06 should run `--smoke` before the first real cell, as spec.md says. A
  `Not logged in` there means the host's `/home/claude/.claude/remote/.oauth_token` is gone or was refreshed
  away. The runner copies the host's current file on every run. The acceptance tests' `plainEnv` drops `PHASE4_*`,
  so acceptance runs put back the real `.oauth_token`, read-only, inside a fake CLI's isolation. The user approved
  that file going into the sandbox, and the acceptance fake never reads it.

## Attempt note

Attempt 1 (auto, from 0e2906d5576b49bb7aea62fb1f7797527ccf2e95; failing test d5097be). Status left open: one Done
when bullet fails, and fixing it needs a decision about credentials (see Ask: user below).

- **Built** (committed with this note): `trial/phase4/claude.mjs` (`MODELS`, `CALL_CAP`, `CELL_CAP`,
  `SEEDED_MAX_CALLS`, `spawnGroup`, `runClaude`, `parseCliJson`, `tokensOf`, `lastLines`),
  `trial/phase4/run-plain.mjs` (`<target> <model>`, `--probe`, `--smoke`, the wrapper and the probe), and
  `src/phase4-plain.test.ts` (17 tests). All of it stays inside `Touches:`.
- **Done when 1 passes:** `npm run build --silent && node --test dist/phase4-plain.test.js` prints `# tests 17`,
  `# pass 17`, `# fail 0` (run fresh after the last edit, about 10 s).
- **Done when 2 passes:** `node trial/phase4/run-plain.mjs --probe` prints `isolation: ok` and exits 0 on this host
  (`HOME=/root`, the three CA variables all `/root/.ccr/ca-bundle.crt`, the TLS request through the proxy).
- **Done when 3 fails:** `node trial/phase4/run-plain.mjs --smoke` prints `smoke: failed: no smoke.txt; model_error
  the CLI reported an error (subtype success, is_error true, exit 1): Not logged in · Please run /login; no
  stderr`, exit 1, cost 0. Nothing was written under `PHASE4_RUNS` (`/home/claude/trial-phase4` still does not exist).
- **Cause, narrowed down with a few tiny haiku calls (about $0.008 in all), each in a throwaway `unshare --mount`:**
  the CLI with only the 14 allowlisted variables, the runner's exact flags (`--setting-sources ""`, `--settings`,
  `--tools`, `--permission-mode dontAsk`, `--allowedTools`), the capability drop, and a fresh tmpfs `/root` holding
  only `.claude/.credentials.json` and the CA bundle, answered `success`. Adding tmpfs mounts over the hidden
  folders one at a time: `/mnt` gave `success`, `/tmp` gave `success`, and `/home/claude` gave `Not logged in`
  (cost 0). So on this host the CLI's sign-in needs something under `/home/claude`, not just
  `~/.claude/.credentials.json`. (That file holds only an `mcpOAuth` entry here.) The map's hidden-`HOME` check
  ("That check did not hide `/home/claude`") never tested the two hides together. I did not find which file it is:
  listing `/home/claude/.claude/` was refused as a credentials area, and I left it there. `CLAUDE_SESSION_INGRESS_TOKEN_FILE`
  names a file under `/home/claude/.claude/remote/`, so that token is the likely one.
- **Acceptance:** `node --test plans/trial-all-targets/acceptance/story_2_run_the_plain_arm_in_isolation.test.mjs`:
  `# pass 14`, `# fail 0`.
- **Also checked:** the wrapper refuses before any mount when `PHASE4_UNSHARE` does not isolate. A stand-in that
  drops the namespace flags gave `phase4-wrapper: not PID 1 of a new pid namespace`, and one with only `--pid`
  gave `not in a new mount namespace`. Both ran inside an outer throwaway `unshare --mount`, with exit 97 and
  `isolation: failed`. I also wanted to show the probe catches a weakened wrapper by mutating a temporary copy
  (no `/home/claude` hide, no `setpriv`, `HOME` not a tmpfs, CA not read-only), but the auto-mode classifier
  denied those runs, so that check was not done.
- **Wrapper decisions, for the next attempt:**
  - A single `/bin/sh -c` script, with paths in single quotes. A path holding `'` or a control character is
    refused.
  - Guards run before any mount: `$$` must be 1, and the mount namespace must differ from the runner's. Then
    `mount --make-rprivate /`.
  - The descriptors are opened first. Then a tmpfs goes over each hidden folder: `/home/claude`, `/tmp`, `/mnt`,
    `PHASE4_RUNS`, the repo and `STEPPER_DIR`. Nested ones are dropped. `HOME` comes last, created if missing.
  - The credentials (mode 600) and the CA files are written back from the descriptors, and the CA files are bound
    read-only. The CLI file and `app/` are bound back through `mount --no-canonicalize --bind /proc/self/fd/N`.
  - Last comes `exec env -u PWD -u OLDPWD -C <app> setpriv ... -- <cli> ...`, because dash exports `PWD` after a
    `cd`. A sentinel line on stderr tells "the wrapper failed" (`isolation_unavailable`, no call) apart from "the
    CLI ran".
  - The probe also checks capabilities, the environment allowlist, every entry of each hidden folder, and
    `PHASE4_RUNS` showing only the folders on the way to `app/`.

## Ask: user

The plain agent cannot sign in on this host with the isolation the spec asks for. With `/home/claude` hidden,
the claude CLI says `Not logged in` even though `~/.claude/.credentials.json` is copied in. Which file under
`/home/claude` it needs could not be read here (see the Attempt note); the session-ingress token under
`/home/claude/.claude/remote/` is the likely one. Making the run work means giving the isolated agent a credential
that spec.md § Interfaces does not list. That is a security and spend call, so it is yours. Options:

- **A. Put that one file back inside, read-only, the way the CA files are put back.** The isolation stays
  otherwise unchanged and the acceptance tests stay as they are (the file is not under `HOME`). The cost: an
  agent we do not trust can read a token that signs in as this session. spec.md § Interfaces ("Reachable paths")
  and this ticket would name the file.
- **B. Give the isolated CLI a credential of its own.** For example, a long-lived token from `claude setup-token`
  passed as `CLAUDE_CODE_OAUTH_TOKEN`, or an `ANTHROPIC_API_KEY` with its own spend limit. The variable is added
  to the allowlist, and the session's own token never enters. This needs a spec.md change (the allowlist) and an
  acceptance-helper change (`ENV_ALLOWLIST` in `plans/trial-all-targets/acceptance/helpers.mjs`), and someone
  has to make the token.
- **C. Hide less of `/home/claude`** (the repo, the stepper checkout and other folders by name, rather than all of
  it). Not recommended: it is a hide list rather than an allowlist, and it would still expose the same token as A.

Nothing in the code depends on which option is chosen beyond the list of files put back or variables passed. A
next attempt starts from the committed runner.

## Consulted (user)

2026-12-01 12:17 UTC, the user chose **A**: reuse this session's sign-in. Put back, read-only, exactly the one file under `/home/claude` the CLI needs to sign in (the way the CA files are put back), and nothing else from `/home/claude`. Name that file in spec.md § Interfaces ("Reachable paths") and in this ticket, and keep everything else in the isolation as it is. B (a separate token) and C (a hide list) are not used. The ENV allowlist and the acceptance helpers stay unchanged.

## Attempt note (2)

Attempt 2 (auto, from aff8b7b; failing test ba61255). Status left open: Done when 3 still fails. The file the
user's answer pointed at (`CLAUDE_SESSION_INGRESS_TOKEN_FILE`) does not sign the CLI in by itself, and testing
the other candidate was denied (see Ask: user below).

- **Built** (committed with this note, inside `Touches:`):
  - `trial/phase4/run-plain.mjs`: when `CLAUDE_SESSION_INGRESS_TOKEN_FILE` is set, the file it names is put back
    the way the CA files are. The runner reads the variable, and the variable is never passed inside. The file
    is opened before the mounts and written after them at the same path. That write uses umask 077, so the file
    is mode 600 in folders of mode 700. It is then bind-mounted read-only onto itself. If the file is missing or
    unreadable, the run is `isolation_unavailable` and the reason names the file.
  - The probe now checks that the sign-in file is readable inside. It also walks every hidden folder and fails on
    any entry that is not on the way to something the wrapper put back. Without that walk, putting back
    `/home/claude/.claude/remote/<file>` would have left the rest of `/home/claude/.claude/` unchecked.
  - `src/phase4-plain.test.ts`: two tests. (1) A dummy sign-in file under the host `/tmp` is readable inside
    with its contents and mode 600. An append to it fails with `EROFS`. A file beside it and one in the folder
    above are not readable. The variable is not passed, and the host file is unchanged. (2) A missing sign-in
    file gives `isolation_unavailable` naming it, with no call. `plainEnv` drops the host's
    `CLAUDE_SESSION_INGRESS_TOKEN_FILE`, so the other tests do not depend on the host's token.
- **Done when 1 passes:** `npm run build --silent && node --test dist/phase4-plain.test.js` printed `# tests 19`,
  `# pass 19`, `# fail 0`.
- **Done when 2 passes:** `node trial/phase4/run-plain.mjs --probe` printed `isolation: ok` and exited 0. The
  session-ingress token was put back, and the new hidden-folder walk found nothing else.
- **Done when 3 fails:** `node trial/phase4/run-plain.mjs --smoke` printed `smoke: failed: no smoke.txt; model_error
  the CLI reported an error (subtype success, is_error true, exit 1): Not logged in · Please run /login; no
  stderr`, exit 1, cost 0. `/home/claude/trial-phase4` still does not exist.
- **Why:** the CLI binary (`/opt/claude-code/bin/claude`, from `grep -a` on its code) looks in a default folder,
  `/home/claude/.claude/remote`, for three names: `.oauth_token`, `.api_key` and `.session_ingress_token`. Two
  exist on this host. I checked their paths only, never their contents: `.oauth_token` (root, 600, 108 bytes)
  and `.session_ingress_token` (root, 600, 898 bytes). With only `.session_ingress_token` put back, the CLI says
  `Not logged in`. So the file that signs it in is most likely `.oauth_token`. I tried one `--smoke` with
  `CLAUDE_SESSION_INGRESS_TOKEN_FILE=/home/claude/.claude/remote/.oauth_token` to put back that file alone. The
  auto-mode classifier denied it ("Unauthorized Access"), and I did not try another way.
- **Acceptance:** `node --test plans/trial-all-targets/acceptance/story_2_run_the_plain_arm_in_isolation.test.mjs`:
  `# pass 14`, `# fail 0`.

## Ask: user

Option A assumed the sign-in file was the session-ingress token. It is not enough on its own. With only
`/home/claude/.claude/remote/.session_ingress_token` put back (read-only, at its path), the CLI answers
`Not logged in`. The CLI's own code looks in `/home/claude/.claude/remote/` for `.oauth_token`, `.api_key` and
`.session_ingress_token`. On this host `.oauth_token` exists too, and it is most likely the file that signs it
in. A run that would have put back `.oauth_token` alone was denied as unauthorized access, so this needs your
say. Options:

- **A2. Put back `/home/claude/.claude/remote/.oauth_token` instead**, read-only, the same way. That file is
  this session's OAuth token, so an agent we do not trust could read it. If it signs the CLI in, `--smoke`
  proves it. The runner would name that path directly, a fixed constant beside the CLI's default folder,
  instead of reading `CLAUDE_SESSION_INGRESS_TOKEN_FILE`. That is a one-line change, plus a matching test edit.
- **A3. Put back both files** in that folder, if `.oauth_token` alone is still `Not logged in`. That exposes more
  than the one file A promised.
- **B. A credential of its own** (as in attempt 1's Ask): `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`,
  or an `ANTHROPIC_API_KEY` with its own spend limit. This needs spec.md and acceptance-helper changes.

Whichever you choose, the run needs explicit approval to use that file, so the classifier allows the smoke run.

## Consulted (user)

2026-12-01 12:28 UTC, the user chose **A2** on the card "Put this session's OAuth sign-in file into the trial sandbox, read-only?" (option "Yes, put .oauth_token in": "The sandbox gets /home/claude/.claude/remote/.oauth_token read-only, plus the session-ingress token only if that alone doesn't sign in."). Put back `/home/claude/.claude/remote/.oauth_token`, read-only, at its path, the same way the CA files are. Keep `.session_ingress_token` only if `.oauth_token` alone does not sign in (that is A3, approved by the same answer). Nothing else from `/home/claude` goes in. B is not used. The env allowlist and the acceptance helpers stay unchanged.

## Review findings (round 1, floor guard)

floor guard: the diff weakens the bar instead of meeting it
empty-catch: src/phase4-plain.test.ts: } catch {}
empty-catch: src/phase4-plain.test.ts: try { seen.cred = fs.readFileSync(path.join(home, '.claude', '.credentials.json'), 'utf8'); } catch 
empty-catch: src/phase4-plain.test.ts: try { seen.credMode = (fs.statSync(path.join(home, '.claude', '.credentials.json')).mode & 0o777).to
empty-catch: src/phase4-plain.test.ts: try { const st = fs.statSync(p); if (st.isDirectory()) fs.readdirSync(p); else fs.readFileSync(p); o
empty-catch: src/phase4-plain.test.ts: try { if (fs.statSync(full).isFile()) seen.appFilesAtStart[String(f)] = f.endsWith('.tgz') ? 'tgz' :
empty-catch: src/phase4-plain.test.ts: try { s.mode = (fs.statSync(CFG.signIn).mode & 0o777).toString(8); } catch {}
empty-catch: src/phase4-plain.test.ts: } catch {}
if a finding is intended, the ticket needs a line like: Floor: allow <category>

## Review findings (round 2, single review)

SPEC
- `npm run build --silent && node --test dist/phase4-plain.test.js` prints `# fail 0`: MET (conductor)
- `node trial/phase4/run-plain.mjs --probe` prints `isolation: ok`: MET (conductor)
- `node trial/phase4/run-plain.mjs --smoke` prints `smoke: ok`: MET (conductor; not re-run, paid)
- scope: OK
- test first: OK

QUALITY
1. blocker trial/phase4/run-plain.mjs (wrapper(), line 251): setpriv drops capabilities but keeps uid 0, and / is ext4 rw with root-owned 755 system dirs, so the agent can rewrite /opt/node22/bin/node, the real CLI, /etc or /usr on the host and escape; /var/tmp and /dev/shm also keep writes across cells. Breaks Story 2 (app/, stdout, stderr are the only kept writes). Fix: make the rest of the tree read-only inside the wrapper (recursive ro bind remount of /, then bind app/ back rw), fresh tmpfs over /var/tmp, /dev/shm and /run, and preferably run the CLI as a non-root uid (setpriv --reuid/--regid/--clear-groups). Add probe and fake checks that writes to /usr, /etc, /opt, the CLI path, /var/tmp and /dev/shm fail.
2. major trial/phase4/run-plain.mjs (HIDDEN_ALWAYS, line 44): a fixed hide list leaves /run (incl. /run/ccr), /var, /srv, /nix, /old_root, /container_info.json, /router.bak visible; spec says a CLI sees only the § Interfaces reachable paths. Fix: build the inside root as an allowlist (fresh tmpfs root with only the spec's system folders bound read-only) or hide every top-level entry not on the list; probe fails on any top-level entry not on it.
3. major trial/phase4/run-plain.mjs (isolationPlan, lines 171-187): PHASE4_SIGN_IN_FILE (not in spec) puts any readable host file inside; the probe treats restored files as kept. Same for the CA variables. Fix: refuse a sign-in or CA file inside the repo, the stepper checkout or PHASE4_RUNS, and require the sign-in file to be named .oauth_token (or drop the variable).
4. major plans/trial-all-targets/spec.md: not updated for the user's answer (handled by the conductor's plan repair, not the builder).
5. minor trial/phase4/run-plain.mjs (callCli/parseCliJson): the agent, as the same uid as PID 1, could likely write a fake JSON line to /proc/1/fd/1 and forge cost/tokens; fix with a non-root uid for the CLI (finding 1) or treat a non-zero exit or signal as costEstimated at the cap.

REVIEW: FAIL

## Review findings (round 1, single review)

SPEC
- `npm run build --silent && node --test dist/phase4-plain.test.js` prints `# fail 0`: MET (conductor)
- `node trial/phase4/run-plain.mjs --probe` prints `isolation: ok`: MET (conductor)
- `node trial/phase4/run-plain.mjs --smoke` prints `smoke: ok`: MET (conductor; not re-run, paid)
- scope: OK
- test first: OK

QUALITY
1. major trial/phase4/claude.mjs (spawnGroup, lines 28 and 65): stdout keeps its first 256 MiB and drops the rest, so an agent writing to the CLI's stdout via /proc/<pid>/fd/1 can fill it and then append a forged result line; the CLI's own last line is thrown away and the forged total_cost_usd is recorded with costEstimated false, understating spend against the $25 limit. Fix: keep a rolling tail of stdout (as stderr does), or count a call whose stdout was cut at its cap with costEstimated true; add a test past the limit.
2. minor plans/trial-all-targets/spec.md § Risks: the CLI runs as the agent's uid and is likely dumpable (ptrace or /proc/1/mem), which is more than the exit-instant race the risk names; dominated by the accepted .oauth_token exposure. Name it in § Risks, or exec the CLI from an execute-only copy.
3. minor trial/phase4/run-plain.mjs (wrapper): the network namespace is shared, so host loopback services (environment-manager on 127.0.0.1:41131, /process_api on 0.0.0.0:2024, the session proxy) are reachable from inside; § Risks names only public web sources.
4. minor trial/phase4/run-plain.mjs (isolationPlan, lines 219-227): a CA variable may name any readable host file outside the three roots (e.g. .session_ingress_token); require it to parse as PEM.
5. minor trial/phase4/run-plain.mjs (makeCell/runCell): only the PHASE4_RUNS root is resolved through symlinks; check realpath(app) lies inside realpath(runs).

REVIEW: FAIL

## Review findings (round 2, single review)

SPEC
- `npm run build --silent && node --test dist/phase4-plain.test.js` prints `# fail 0`: MET (conductor)
- `node trial/phase4/run-plain.mjs --probe` prints `isolation: ok`: MET (conductor)
- `node trial/phase4/run-plain.mjs --smoke` prints `smoke: ok`: MET (conductor; not re-run, paid)
- scope: OK
- test first: OK

QUALITY
1. major trial/phase4/claude.mjs (parseCliJson) and trial/phase4/run-plain.mjs (callCli): an agent that writes a forged result line and then a fragment with no newline makes the CLI's real line unparseable (`x{...}`), so the parser falls back to the forged line and records its cost with costEstimated false (parseCliJson(forged + "\n" + "x" + real + "\n") returns 0.0001, not 0.37). Fix: in the plain callCli, count the call at its per-call cap with costEstimated true whenever the last non-empty stdout line does not parse as an object; add a fake mode `dangling` and assert cap and estimated.
2. minor trial/phase4/run-plain.mjs (settings): PHASE4_AGENT_MINUTES above ~35791 overflows Node's timer and every run times out at once; refuse it as a usage error.
3. minor trial/phase4/run-plain.mjs (wrapper, last 3 lines): env and setpriv are looked up through the caller's PATH while still root; call them through the system PATH and pass the caller's PATH to the program.
4. minor trial/phase4/run-plain.mjs (runCell): console.error(run.reason) prints agent-controlled text raw; replace control characters other than newline before printing.

REVIEW: FAIL
