// Story 5: Judge all five targets in one command
// Needs network, /home/claude/.stepper-venv, the stepper checkout and the browser. These checks run
// `node trial/accept-ui.mjs todo` against a git copy of the stepper checkout (STEPPER_DIR), so the real
// checkout is never written; the whole `npm run accept:ui` is run by goal_and_the_bar.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ENV, LONG, REPO, TARGETS, gitStatus, lastLine, lines, out, readJson, run, runAndInterrupt, stepperGitSandbox,
  withStepperLock,
} from './helpers.mjs';

const ACCEPT_UI = join(REPO, 'trial', 'accept-ui.mjs');
const SHOTS = join(REPO, 'out', 'screenshots');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const workflowsOf = (t) => {
  const d = join(REPO, 'targets', t, 'workflows');
  return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.json')).sort() : [];
};

/** Every ui-pages.json under out/accept-ui/<t>/ (the generated app lives there). */
function uiPagesOf(t) {
  const root = join(REPO, 'out', 'accept-ui', t);
  if (!existsSync(root)) return null;
  const hit = readdirSync(root, { recursive: true }).map(String)
    .find((f) => f.endsWith('ui-pages.json') && !f.includes('node_modules'));
  return hit ? readJson(join(root, hit)) : null;
}

/** One run of `node trial/accept-ui.mjs todo` against a git sandbox, shared by the tests of this file. */
let todoRun;
function acceptTodo() {
  todoRun ??= withStepperLock(async () => {
    const stepperDir = stepperGitSandbox();
    const before = gitStatus(stepperDir);
    rmSync(join(SHOTS, 'todo'), { recursive: true, force: true });
    const r = await run(process.execPath, [ACCEPT_UI, 'todo'], { env: { ...ENV, STEPPER_DIR: stepperDir } });
    return { r, before, after: gitStatus(stepperDir), pages: uiPagesOf('todo') };
  });
  return todoRun;
}

// - [ ] Each wired target has `targets/<t>/workflows/*.json`, written from `targets/<t>/requests.md` only,
//       mixing `<t>_` web steps with `http_` steps that check the API agrees.
test('each wired target has targets/<t>/workflows/*.json mixing <t>_ web steps with http_ steps', () => {
  for (const t of TARGETS) {
    const files = workflowsOf(t);
    assert.ok(files.length > 0, `targets/${t}/workflows/ should hold at least one workflow`);
    const actions = files.flatMap((f) => JSON.stringify(readJson(join(REPO, 'targets', t, 'workflows', f)).steps ?? [])
      .match(/"action":"[^"]+"/g) ?? []).map((a) => a.slice(10, -1));
    assert.ok(actions.some((a) => a.startsWith(`${t}_`)), `targets/${t} workflows should use ${t}_ web steps`);
    assert.ok(actions.some((a) => a.startsWith('http_')), `targets/${t} workflows should use http_ steps`);
  }
});

// - [ ] `npm run accept:ui` generates each target with `--ui <t>`, installs the generated site and the http
//       domain into `STEPPER_DIR` (default `/home/claude/playwright-stepper-framework`), runs every workflow
//       with `--heal 0`, removes everything it installed, and prints `<t>: <W> workflows passed, <F> failed,
//       <S> screenshots` per target and `accept:ui: <W> workflows passed, <F> failed, <S> screenshots` last.
test('accept-ui runs every workflow of the target and prints the per-target and the last summary lines', LONG, async () => {
  const { r, pages } = await acceptTodo();
  const w = workflowsOf('todo').length;
  assert.ok(w > 0, 'targets/todo/workflows/ should hold workflows');
  assert.equal(r.status, 0, `accept-ui todo should exit 0:\n${out(r).slice(-4000)}`);
  assert.ok(pages && Array.isArray(pages.pages), 'out/accept-ui/todo/ should hold the generated app with ui-pages.json');
  const s = pages.pages.length * 2;
  assert.ok(lines(r.stdout).includes(`todo: ${w} workflows passed, 0 failed, ${s} screenshots`),
    `accept-ui should print "todo: ${w} workflows passed, 0 failed, ${s} screenshots"; got:\n${r.stdout.slice(-3000)}`);
  assert.equal(lastLine(r.stdout), `accept:ui: ${w} workflows passed, 0 failed, ${s} screenshots`);
});

// - [ ] It saves a full-page PNG for every page in `ui-pages.json`, in light and dark, to
//       `out/screenshots/<t>/<resource-path>-<page>-<theme>.png`.
test('accept-ui saves a PNG for every page in ui-pages.json, in light and dark', LONG, async () => {
  const { pages } = await acceptTodo();
  assert.ok(pages && Array.isArray(pages.pages) && pages.pages.length > 0, 'ui-pages.json should list the pages');
  for (const p of pages.pages) {
    for (const theme of ['light', 'dark']) {
      const f = join(SHOTS, 'todo', `${p.resource}-${p.page}-${theme}.png`);
      assert.ok(existsSync(f), `${f} should exist`);
      assert.ok(readFileSync(f).subarray(0, 8).equals(PNG), `${f} should be a PNG`);
      assert.ok(statSync(f).size > 1000, `${f} should hold a picture`);
    }
  }
});

// - [ ] After it ends, pass or fail (and after Ctrl-C), `git -C $STEPPER_DIR status --porcelain` prints the
//       same as before it started; it refuses to start when a path it would install already exists there.
test('after accept-ui ends, git status of STEPPER_DIR is as before it started', LONG, async () => {
  const { r, before, after } = await acceptTodo();
  assert.ok(lines(r.stdout).some((l) => l.startsWith('todo: ')), `accept-ui should have run the todo target:\n${out(r).slice(-3000)}`);
  assert.equal(after, before, 'accept-ui should leave STEPPER_DIR as it found it');
});

test('after Ctrl-C, git status of STEPPER_DIR is as before it started', LONG, () => withStepperLock(async () => {
  assert.ok(existsSync(ACCEPT_UI), 'trial/accept-ui.mjs should exist');
  const stepperDir = stepperGitSandbox();
  const before = gitStatus(stepperDir);
  const r = await runAndInterrupt(process.execPath, [ACCEPT_UI, 'todo'], { env: { ...ENV, STEPPER_DIR: stepperDir } },
    () => existsSync(join(stepperDir, 'stepper', 'sites', 'http')) || existsSync(join(stepperDir, 'stepper', 'sites', 'todo')));
  assert.ok(r.status !== null || r.signal, `accept-ui should have ended:\n${out(r).slice(-2000)}`);
  assert.equal(gitStatus(stepperDir), before, 'after Ctrl-C STEPPER_DIR should be as before');
}));

test('accept-ui refuses to start when a path it would install already exists in STEPPER_DIR', LONG, () => withStepperLock(async () => {
  assert.ok(existsSync(ACCEPT_UI), 'trial/accept-ui.mjs should exist');
  const stepperDir = stepperGitSandbox();
  const squatter = join(stepperDir, 'stepper', 'sites', 'http', 'register.py');
  mkdirSync(join(stepperDir, 'stepper', 'sites', 'http'), { recursive: true });
  writeFileSync(squatter, '# already here\n');
  const before = gitStatus(stepperDir);
  const r = await run(process.execPath, [ACCEPT_UI, 'todo'], { env: { ...ENV, STEPPER_DIR: stepperDir } });
  assert.notEqual(r.status, 0, `accept-ui should refuse:\n${out(r).slice(-2000)}`);
  assert.equal(readFileSync(squatter, 'utf8'), '# already here\n', 'the existing file should be untouched');
  assert.equal(gitStatus(stepperDir), before, 'nothing should be installed');
}));

// - [ ] `node trial/accept-ui.mjs <target> ...` runs only the named targets; an unknown name exits 1 and
//       lists the known ones.
test('node trial/accept-ui.mjs <target> runs only the named targets', LONG, async () => {
  const { r } = await acceptTodo();
  assert.ok(lines(r.stdout).some((l) => l.startsWith('todo: ')), `the todo target should run:\n${r.stdout.slice(-2000)}`);
  for (const t of TARGETS.filter((x) => x !== 'todo')) {
    assert.ok(!lines(r.stdout).some((l) => l.startsWith(`${t}: `)), `only todo should run; ${t} ran too`);
  }
});

test('an unknown target name exits 1 and lists the known ones', async () => {
  const r = await run(process.execPath, [ACCEPT_UI, 'no-such-target']);
  assert.equal(r.status, 1, `an unknown target should exit 1; got ${r.status}\n${out(r)}`);
  for (const t of TARGETS) assert.ok(out(r).includes(t), `the message should list ${t}; got:\n${out(r)}`);
});
