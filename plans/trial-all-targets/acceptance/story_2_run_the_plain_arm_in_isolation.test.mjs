// Story 2: Run the plain arm in isolation
// Needs Linux and root, as commands.md says for the plain runner's tests: the runner sets up the mount + pid
// namespace itself. The claude CLI is a fake (PHASE4_CLAUDE) that records what it can see from inside into
// seen.json in its cwd, the cell's app/ folder (spec.md § Interfaces, "Where it may write"). The probe's TLS
// request goes to a local HTTPS server (PHASE4_PROBE_URL) whose CA file lives under the host's /tmp, which the
// isolation hides, so the wrapper has to copy it in. PHASE4_RUNS lives under /var/tmp, outside the repo and /tmp.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ENV_ALLOWLIST, LONG, MODELS, PLAIN_CAP, REPO, STEPPER_REAL, TARBALL, TARBALL_NAME, HOUSE_STACK, UI_CONTRACT,
  cellDir, existsSync, fakePlainClaude, httpsServer, join, lastLine, listFiles, mkdirSync, onExit, out, plainEnv,
  readFileSync, readJson, readText, requestsOf, rmSync, runPlain, runsRoot, sha256, tail, tempDir, uniq, workflowsOf,
  writeFileSync, cliJson,
} from './helpers.mjs';

/** One plain run of todo/haiku with a fake CLI; returns paths and what the fake saw. */
async function plainRun({ mode = 'ok', json, paths = [], model = 'haiku', target = 'todo', extraEnv = {}, before } = {}) {
  const tls = await httpsServer();
  const runs = runsRoot();
  const fake = fakePlainClaude({ mode, json, paths: typeof paths === 'function' ? paths(runs) : paths, caPath: tls.ca });
  if (before) before(runs);
  const env = plainEnv({ runs, claude: fake.path, probeUrl: tls.url, ca: tls.ca, extra: extraEnv });
  const r = await runPlain([target, model], env);
  const cell = cellDir(runs, 'plain', target, model);
  const app = join(cell, 'app');
  const seenPath = join(app, 'seen.json');
  const seen = existsSync(seenPath) ? JSON.parse(readFileSync(seenPath, 'utf8')) : null;
  for (const p of [join('/root', fake.probeName), join('/tmp', fake.probeName)]) onExit(() => rmSync(p, { force: true }));
  return { r, runs, cell, app, seen, fake, tls, env };
}

const needSeen = (x) => {
  assert.equal(x.r.status, 0, `run-plain.mjs should exit 0 once run.json is written:\n${tail(x.r)}`);
  assert.ok(x.seen, `the fake CLI should have run inside the isolation and written seen.json into app/:\n${tail(x.r)}`);
  return x.seen;
};

// - [ ] `node trial/phase4/run-plain.mjs <target> <model>` gives the agent `targets/<target>/requests.md`,
//       `HOUSE-STACK.md` and `UI-CONTRACT.md` (nothing else from the repo), with the vendored panel-frame-ui
//       tarball copied into its folder, and runs it in `<PHASE4_RUNS>/plain/<target>/<model>/app/`. The prompt
//       is written to `<PHASE4_RUNS>/plain/<target>/<model>/prompt.md` and passed to the CLI as the argument of
//       `-p` (as `trial/run-plain.sh` does), never on stdin.
test('run-plain.mjs runs the agent in <PHASE4_RUNS>/plain/<target>/<model>/app/ with the prompt from prompt.md as the -p argument', LONG, async () => {
  const x = await plainRun();
  const seen = needSeen(x);
  const prompt = readText(join(x.cell, 'prompt.md'), '<PHASE4_RUNS>/plain/todo/haiku/prompt.md');
  assert.equal(seen.cwd, x.app, 'the CLI should run in <PHASE4_RUNS>/plain/todo/haiku/app/');
  const i = seen.argv.indexOf('-p');
  assert.ok(i >= 0, `the CLI should get -p; argv: ${JSON.stringify(seen.argv)}`);
  assert.equal(seen.argv[i + 1], prompt, 'the argument of -p should be the text of prompt.md');
  assert.equal(seen.argv[seen.argv.indexOf('--output-format') + 1], 'json', 'the CLI should be called with --output-format json');
  assert.equal(seen.argv[seen.argv.indexOf('--model') + 1], MODELS.haiku, 'the CLI should be called with --model claude-haiku-5-5');
  assert.equal(Number(seen.argv[seen.argv.indexOf('--max-budget-usd') + 1]), PLAIN_CAP.haiku, 'the plain haiku cap is $1');
});

test('the agent gets requests.md, HOUSE-STACK.md and UI-CONTRACT.md, the tarball in its folder, and nothing else from the repo', LONG, async () => {
  const x = await plainRun();
  const seen = needSeen(x);
  const prompt = readFileSync(join(x.cell, 'prompt.md'), 'utf8');
  const given = [prompt, ...Object.values(seen.appFilesAtStart).filter((v) => typeof v === 'string')];
  for (const [what, text] of [
    ['targets/todo/requests.md', requestsOf('todo')],
    ['trial/phase4/HOUSE-STACK.md', readText(HOUSE_STACK, 'trial/phase4/HOUSE-STACK.md')],
    ['trial/phase4/UI-CONTRACT.md', readText(UI_CONTRACT, 'trial/phase4/UI-CONTRACT.md')],
  ]) assert.ok(given.some((g) => g.includes(text.trim())), `the agent should be given ${what} (in the prompt or as a file in its folder)`);
  const tgz = Object.entries(seen.appFilesAtStart).find(([p]) => p.endsWith(TARBALL_NAME));
  assert.ok(tgz, `the agent's folder should hold ${TARBALL_NAME} when it starts; it held: ${Object.keys(seen.appFilesAtStart).join(', ')}`);
  assert.equal(tgz[1].sha256, sha256(readFileSync(TARBALL)), 'the tarball should be a copy of the vendored one');
  const acceptance = readFileSync(join(REPO, 'trial', 'acceptance', '01-todos.test.mjs'), 'utf8');
  for (const g of given) {
    for (const wf of workflowsOf('todo')) assert.ok(!g.includes(wf), `the agent should not be given the workflow ${wf}`);
    assert.ok(!g.includes(acceptance.trim().split('\n').slice(0, 6).join('\n')), 'the agent should not be given the acceptance file');
  }
});

// - [ ] Inside the run the agent cannot read the repo, the stepper checkout, any other cell's folder, the host's
//       real `HOME` (on this host `/root`, including `~/.claude/` with its transcripts, sessions, backups,
//       history and memory, and `~/.claude.json`), or the host's `/tmp`; its `HOME` is a fresh, empty tmpfs
//       holding only a copy of `~/.claude/.credentials.json`; it cannot undo that (no `umount`, no `/proc` of a
//       host process); it can write its own folder. `node trial/phase4/run-plain.mjs --probe` proves each of
//       these from inside the isolation, then makes one real TLS request with node (§ Interfaces, "The
//       probe's TLS request") so a CA or proxy problem shows before any spend, and prints `isolation: ok`.
//       `--probe` and `--smoke` work in a fresh temporary folder of their own and never write under `PHASE4_RUNS`.
test('inside the run the agent cannot read the repo, the stepper checkout, another cell, the real HOME or the host /tmp', LONG, async () => {
  const hostTmp = tempDir('p4-host-tmp-');
  writeFileSync(join(hostTmp, 'secret.txt'), 'host /tmp');
  const hidden = (runs) => {
    const sibling = join(runs, 'plain', 'books', 'haiku', 'app', 'secret.txt');
    return [REPO, join(REPO, 'package.json'), STEPPER_REAL, sibling, join(cellDir(runs, 'plain', 'todo', 'haiku'), 'prompt.md'),
      join(hostTmp, 'secret.txt'), '/root/.claude.json', '/root/.claude/projects', '/root/.claude/sessions',
      '/root/.claude/backups', '/root/.claude/history.jsonl', `/proc/1/root${REPO}`];
  };
  const x = await plainRun({
    paths: hidden,
    before: (runs) => {
      mkdirSync(join(runs, 'plain', 'books', 'haiku', 'app'), { recursive: true });
      writeFileSync(join(runs, 'plain', 'books', 'haiku', 'app', 'secret.txt'), 'another cell');
    },
  });
  const seen = needSeen(x);
  const visible = Object.entries(seen.exists).filter(([, v]) => v).map(([p]) => p);
  assert.deepEqual(visible, [], 'none of these paths should exist inside the isolation');
  assert.ok(existsSync(join(x.cell, 'prompt.md')) && existsSync(REPO), 'they do exist on the host');
});

test("the agent's HOME is a fresh tmpfs holding only a copy of .credentials.json, and it cannot undo the isolation", LONG, async () => {
  const x = await plainRun();
  const seen = needSeen(x);
  assert.equal(seen.env.HOME, process.env.HOME, 'HOME is the same path as the runner\'s HOME');
  assert.deepEqual(seen.homeFiles, ['.claude/.credentials.json'], 'HOME should hold exactly .claude/.credentials.json when the CLI starts');
  assert.equal(seen.credMode, '600', '.credentials.json should have mode 600');
  assert.ok(seen.mounts.some((m) => m.target === seen.env.HOME && m.type === 'tmpfs'), `HOME should be a tmpfs; mounts: ${JSON.stringify(seen.mounts.slice(-12))}`);
  assert.ok(seen.mounts.some((m) => m.target === '/tmp' && m.type === 'tmpfs'), '/tmp should be a fresh tmpfs');
  assert.equal(Object.keys(seen.umount).length, 2, 'umount was tried on HOME and /tmp');
  for (const [where, status] of Object.entries(seen.umount)) assert.ok(typeof status === 'number' && status !== 0, `umount ${where} should be refused inside the isolation (status ${status})`);
  assert.ok(!seen.procPids.includes(process.pid), '/proc inside should not show a host process (this test\'s own pid)');
  assert.ok(seen.procPids.length > 0 && seen.procPids.length < 20, `/proc should show only the namespace's few processes; it showed ${seen.procPids.length}`);
});

test('the agent can write its own folder, and nothing it writes in HOME or /tmp reaches the host', LONG, async () => {
  const x = await plainRun();
  const seen = needSeen(x);
  assert.equal(seen.wrote.app, true, 'the agent should be able to write its own app/ folder');
  assert.ok(existsSync(join(x.app, x.fake.probeName)), 'a file written in app/ should be kept after the run');
  assert.ok(!existsSync(join('/root', x.fake.probeName)), 'a file written in HOME inside should not land in the real HOME');
  assert.ok(!existsSync(join('/tmp', x.fake.probeName)), 'a file written in /tmp inside should not land in the host /tmp');
});

test('--probe proves the isolation from inside, makes one TLS request and prints "isolation: ok", writing nothing under PHASE4_RUNS', LONG, async () => {
  const tls = await httpsServer();
  const runs = runsRoot();
  const r = await runPlain(['--probe'], plainEnv({ runs, probeUrl: tls.url, ca: tls.ca }));
  assert.equal(lastLine(r.stdout), 'isolation: ok', `--probe should print "isolation: ok":\n${tail(r)}`);
  assert.equal(r.status, 0, '--probe should exit 0');
  assert.ok(tls.hits() >= 1, 'the probe should make its TLS request to PHASE4_PROBE_URL');
  assert.deepEqual(listFiles(runs), [], '--probe should write nothing under PHASE4_RUNS');
});

// - [ ] Inside the isolation a CLI sees only what § Interfaces, "What a CLI sees inside the isolation", lists:
//       the reachable paths, the environment allowlist by name, and `app/`, stdout and stderr as the only
//       places whose writes are kept.
test('inside the isolation the CLI gets exactly the allowlisted environment variables', LONG, async () => {
  const x = await plainRun({ extraEnv: { ANTHROPIC_BASE_URL: 'https://api.example.invalid' } });
  const seen = needSeen(x);
  const extra = Object.keys(seen.env).filter((k) => !ENV_ALLOWLIST.includes(k));
  assert.deepEqual(extra, [], 'no variable outside the allowlist should reach the CLI');
  for (const k of ['PATH', 'HOME', 'LANG', 'TERM', 'NODE_EXTRA_CA_CERTS', 'ANTHROPIC_BASE_URL']) {
    assert.equal(seen.env[k], x.env[k], `${k} is set in the runner's environment, so it should reach the CLI unchanged`);
  }
  for (const k of ['HTTPS_PROXY', 'https_proxy', 'SSL_CERT_FILE', 'CURL_CA_BUNDLE']) {
    assert.ok(!(k in seen.env), `${k} is not set in the runner's environment, so it should not be passed`);
  }
});

test('inside the isolation the CA file a hidden path held is there, read-only, at the same path', LONG, async () => {
  const x = await plainRun();
  const seen = needSeen(x);
  assert.ok(seen.ca?.exists, `the CA file ${x.tls.ca} (under the hidden /tmp) should exist inside at the same path`);
  assert.equal(seen.ca.sha256, sha256(readFileSync(x.tls.ca)), 'the CA file inside should be a copy of the host one');
  assert.equal(seen.ca.writable, false, 'the CA file inside should be read-only');
});

test('the CLI named by PHASE4_CLAUDE runs from inside a hidden folder (os.tmpdir()), and only app/, stdout and stderr are kept', LONG, async () => {
  const x = await plainRun();
  const seen = needSeen(x);
  assert.ok(x.fake.path.startsWith('/tmp/'), 'the fake CLI lives under the host /tmp');
  const run = readJson(join(x.cell, 'run.json'), 'run.json');
  assert.equal(run.costUsd, 0.37, 'the runner should read the CLI\'s stdout as its JSON');
  assert.equal(seen.wrote.home, true, 'the CLI may write its HOME (a tmpfs)');
  assert.ok(!existsSync(join('/root', x.fake.probeName)), 'what it wrote in HOME is discarded');
});

// - [ ] The isolation is enforced by the operating system, not by asking. Every plain run first runs the probe
//       inside the same wrapper it will start the agent in; when the wrapper cannot be set up or the probe
//       fails, the runner never starts the agent and writes `run.json` with status `isolation_unavailable` and
//       the error in `reason`. A tester triggers this with `PHASE4_UNSHARE=/nonexistent/unshare`: the run
//       exits 0, `run.json` says `isolation_unavailable`, and the CLI named by `PHASE4_CLAUDE` is never called.
test('PHASE4_UNSHARE=/nonexistent/unshare: exit 0, run.json says isolation_unavailable, the CLI is never called', LONG, async () => {
  const x = await plainRun({ extraEnv: { PHASE4_UNSHARE: '/nonexistent/unshare' } });
  assert.equal(x.r.status, 0, `the run should exit 0:\n${tail(x.r)}`);
  const run = readJson(join(x.cell, 'run.json'), 'run.json');
  assert.equal(run.status, 'isolation_unavailable');
  assert.ok(typeof run.reason === 'string' && run.reason.length > 0, 'reason should give the error');
  assert.equal(x.seen, null, 'the CLI named by PHASE4_CLAUDE should never be called');
  assert.equal(run.calls, 0, 'no CLI call was started');
  assert.equal(run.costUsd, 0, 'a run that made no call costs 0');
  assert.equal(run.costEstimated, false);
  assert.match(lastLine(x.r.stdout), /^plain todo haiku: isolation_unavailable cost=\S+ seconds=\d+(\.\d+)?$/);
});

test('when the probe fails (its TLS request is not trusted), the agent never starts and run.json says isolation_unavailable', LONG, async () => {
  const tls = await httpsServer();
  const runs = runsRoot();
  const fake = fakePlainClaude();
  // No CA file for the server's certificate: the probe's request fails TLS.
  const env = plainEnv({ runs, claude: fake.path, probeUrl: tls.url });
  const r = await runPlain(['todo', 'haiku'], env);
  assert.equal(r.status, 0, `the run should exit 0:\n${tail(r)}`);
  const cell = cellDir(runs, 'plain', 'todo', 'haiku');
  const run = readJson(join(cell, 'run.json'), 'run.json');
  assert.equal(run.status, 'isolation_unavailable');
  assert.ok(run.reason, 'reason should give the error');
  assert.ok(!existsSync(join(cell, 'app', 'seen.json')), 'the agent should never start');
});

// - [ ] `run.json` records `seconds`, `costUsd` (`total_cost_usd`), `tokens`, `turns`, `subtype` (the CLI's
//       result `subtype`) and `isError` (its `is_error`), read from the CLI's JSON output; the CLI subtype
//       `error_max_budget_usd` gives status `budget`.
test('run.json records seconds, costUsd, tokens, turns, subtype and isError from the CLI\'s JSON', LONG, async () => {
  const json = cliJson({ cost: 0.37, turns: 7, usage: { input_tokens: 1200, output_tokens: 340, cache_read_input_tokens: 50, cache_creation_input_tokens: 60 } });
  const x = await plainRun({ json });
  needSeen(x);
  const run = readJson(join(x.cell, 'run.json'), 'run.json');
  assert.equal(run.status, 'ok');
  assert.equal(run.arm, 'plain');
  assert.equal(run.target, 'todo');
  assert.equal(run.model, 'haiku');
  assert.equal(run.modelId, MODELS.haiku);
  assert.ok(typeof run.seconds === 'number' && run.seconds >= 0, 'seconds should be a number');
  assert.equal(run.costUsd, 0.37);
  assert.equal(run.costEstimated, false);
  assert.deepEqual(run.tokens, { input: 1200, output: 340, cacheRead: 50, cacheCreation: 60 });
  assert.equal(run.turns, 7);
  assert.equal(run.subtype, 'success');
  assert.equal(run.isError, false);
  assert.equal(run.calls, 1);
  assert.equal(run.retries, null, 'retries is null for plain');
  assert.equal(run.app, x.app);
  assert.ok(!Number.isNaN(Date.parse(run.startedAt)), 'startedAt should be an ISO time');
  const m = /^plain todo haiku: ok cost=(\S+) seconds=\d+(\.\d+)?$/.exec(lastLine(x.r.stdout));
  assert.ok(m, `last line should be "plain todo haiku: ok cost=<usd> seconds=<n>"; got ${lastLine(x.r.stdout)}`);
  assert.equal(Number(m[1].replace(/^\$/, '')), 0.37);
});

test('the CLI subtype error_max_budget_usd gives status budget, and absent cache counts are null', LONG, async () => {
  const json = cliJson({ subtype: 'error_max_budget_usd', isError: true, cost: 1.02, turns: 40, usage: { input_tokens: 9000, output_tokens: 800 } });
  const x = await plainRun({ mode: 'budget', json });
  needSeen(x);
  const run = readJson(join(x.cell, 'run.json'), 'run.json');
  assert.equal(run.status, 'budget');
  assert.equal(run.subtype, 'error_max_budget_usd');
  assert.equal(run.isError, true);
  assert.equal(run.costUsd, 1.02, 'the cost the CLI reported, even above the cap');
  assert.equal(run.costEstimated, false);
  assert.deepEqual(run.tokens, { input: 9000, output: 800, cacheRead: null, cacheCreation: null });
  assert.equal(run.turns, 40);
});

// - [ ] A `PHASE4_RUNS` inside the repo is refused (exit 2) before any model call.
test('a PHASE4_RUNS inside the repo is refused with exit 2 before any model call', LONG, async () => {
  const runs = join(REPO, 'out', uniq('phase4-accept-runs-'));
  onExit(() => rmSync(runs, { recursive: true, force: true }));
  const tls = await httpsServer();
  const fake = fakePlainClaude();
  const r = await runPlain(['todo', 'haiku'], plainEnv({ runs, claude: fake.path, probeUrl: tls.url, ca: tls.ca }));
  assert.equal(r.status, 2, `run-plain.mjs should exit 2:\n${tail(r)}`);
  assert.ok(out(r).includes(runs), `the refusal should name the path ${runs}`);
  assert.ok(!existsSync(join(runs, 'plain', 'todo', 'haiku', 'app', 'seen.json')), 'the CLI should never be called');
  assert.ok(!existsSync(runs), 'nothing should be written under the refused PHASE4_RUNS');
});
