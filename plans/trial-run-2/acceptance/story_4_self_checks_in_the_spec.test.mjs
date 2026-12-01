// Story 4: Self-checks in the spec.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  BUILD_JS, ENV, MIN, REPO, RUN_SEEDED, STEPPER_DIR, STEPPER_PYTHON, dist, existsSync, fakeClaude, join, lines, node,
  phase4Env, readJson, readdirSync, tail, tempDir, writeFileSync,
} from './helpers.mjs';

const todoSpec = () => readJson(join(REPO, 'examples', 'http', 'todos.spec.json'));
const SMOKE = {
  name: 'smoke',
  description: 'A todo added in the UI can be looked up over HTTP.',
  steps: [
    { action: 'todo_create', description: 'UI: add a todo', extra: { resource: 'todos', values: { Title: 'Buy milk' }, store_id_as: 'milk_id' } },
    { action: 'http_request', description: 'API: look it up', extra: { method: 'GET', path: '/todos/{{milk_id}}' } },
    { action: 'http_assert_status', description: 'API: it is there', extra: { expected: 200 } },
  ],
};
const withChecks = (checks) => ({ ...todoSpec(), checks });
const misspelled = () => {
  const c = structuredClone(SMOKE);
  c.steps[0].extra.store_ide_as = c.steps[0].extra.store_id_as;
  delete c.steps[0].extra.store_id_as;
  return c;
};

/** `node dist/backend/build.js <spec> <out> [args]` for a spec object; resolves the run, the out folder and its files. */
async function build(spec, args = ['--ui', 'todo'], { env = {}, timeoutMs = 15 * MIN } = {}) {
  const dir = tempDir('tr2-checks-');
  const specPath = join(dir, 'spec.json');
  writeFileSync(specPath, JSON.stringify(spec, null, 2));
  const outDir = join(dir, 'app');
  const r = await node(BUILD_JS, [specPath, outDir, ...args], { env, timeoutMs });
  const written = existsSync(outDir) ? readdirSync(outDir) : [];
  return { r, outDir, written };
}
const problemLines = (r) => lines(r.stdout).filter((l) => l.startsWith('- '));

// - [ ] A house spec may have `checks: [{ name, description, steps: [{ action, description, extra? }] }]`
//       (Interfaces). `validateHouseSpec` checks their shape.
describe('validateHouseSpec checks the shape of checks', () => {
  const errorsOf = (checks) => dist('http/spec.js').validateHouseSpec(withChecks(checks));
  const NAME_RULE = 'name must match ^[a-z][a-z0-9_]{0,40}$';

  test('a well-formed check is accepted, and a name that is not ^[a-z][a-z0-9_]{0,40}$ is refused', () => {
    assert.deepEqual(errorsOf([SMOKE]), [], 'a well-formed check should be accepted');
    for (const name of ['../x', 'A B', '1abc', `a${'b'.repeat(41)}`]) {
      const errs = errorsOf([{ ...SMOKE, name }]);
      assert.ok(errs.some((e) => e.includes(`checks[0]: ${NAME_RULE}`)), `name ${JSON.stringify(name)} should be refused with "checks[0]: ${NAME_RULE}"; got ${JSON.stringify(errs)}`);
    }
    assert.deepEqual(errorsOf([{ ...SMOKE, name: `a${'b'.repeat(40)}` }]), [], 'a 41-character name is still allowed');
  });

  test('check names are unique', () => {
    assert.deepEqual(errorsOf([SMOKE, { ...SMOKE, name: 'other' }]), []);
    const errs = errorsOf([SMOKE, { ...SMOKE }]);
    assert.ok(errs.some((e) => /checks\[1\]/.test(e) && /smoke/.test(e)), `a second check named smoke should be refused, naming checks[1]; got ${JSON.stringify(errs)}`);
  });

  test('a check\'s description is a non-empty string', () => {
    for (const description of ['', 7, undefined]) {
      const errs = errorsOf([{ ...SMOKE, description }]);
      assert.ok(errs.some((e) => /checks\[0\]/.test(e)), `description ${JSON.stringify(description)} should be refused; got ${JSON.stringify(errs)}`);
    }
  });

  test('a check holds 1 to 50 steps', () => {
    const step = SMOKE.steps[1];
    assert.deepEqual(errorsOf([{ ...SMOKE, steps: Array(50).fill(step) }]), [], '50 steps are allowed');
    for (const steps of [[], Array(51).fill(step)]) {
      const errs = errorsOf([{ ...SMOKE, steps }]);
      assert.ok(errs.some((e) => /checks\[0\]/.test(e)), `${steps.length} steps should be refused; got ${JSON.stringify(errs)}`);
    }
  });

  test('each step has a string action and description, an object extra when present, and no other key', () => {
    const bad = [
      { description: 'no action' },
      { action: 7, description: 'a number action' },
      { action: 'http_request' },
      { action: 'http_request', description: 'extra is a list', extra: [] },
      { action: 'http_request', description: 'extra is a string', extra: 'GET /todos' },
      { action: 'http_request', description: 'a key no step has', extra: { method: 'GET', path: '/todos' }, element: { css: '.x' } },
    ];
    for (const s of bad) {
      const errs = errorsOf([{ ...SMOKE, steps: [s] }]);
      assert.ok(errs.some((e) => /checks\[0\]/.test(e)), `step ${JSON.stringify(s)} should be refused; got ${JSON.stringify(errs)}`);
    }
    assert.deepEqual(errorsOf([{ ...SMOKE, steps: [{ action: 'http_request', description: 'no extra at all' }] }]), [], 'extra is optional');
  });
});

// - [ ] `node dist/backend/build.js <spec> <out> --ui <name>` writes each check as
//       `stepper-site/stepper/sites/<name>/workflows/<name>_check_<check name>.json`. Before anything is written, it
//       validates every check with the stepper (`trial/stepper.mjs`'s validate, the app's own site installed). A bad
//       block or param exits 2 with one `- checks[<i>] "<name>": ...` line per problem, carrying the book's message,
//       `fix` and `see`.
describe('build.js and checks', () => {
  test('writes each check into the app\'s stepper site', { timeout: 30 * MIN }, async () => {
    const { r, outDir } = await build(withChecks([SMOKE]));
    assert.equal(r.status, 0, tail(r));
    const file = join(outDir, 'stepper-site', 'stepper', 'sites', 'todo', 'workflows', 'todo_check_smoke.json');
    assert.ok(existsSync(file), 'stepper-site/stepper/sites/todo/workflows/todo_check_smoke.json should be written');
    assert.deepEqual(readJson(file), { name: 'todo — check: smoke', description: SMOKE.description, steps: SMOKE.steps });
  });

  test('a misspelled param exits 2 with one "- checks[i]" line carrying the book\'s message, fix and see; nothing is written', { timeout: 15 * MIN }, async () => {
    const { r, written } = await build(withChecks([misspelled()]));
    assert.equal(r.status, 2, tail(r));
    const ps = problemLines(r);
    assert.equal(ps.length, 1, `one problem, one line:\n${r.stdout}`);
    assert.match(ps[0], /^- checks\[0\] "smoke": steps\[0\]\.extra\.store_ide_as:? unknown_param: \S.*; fix: \S.*; see \S/);
    assert.deepEqual(written, [], 'nothing should be written');
  });

  test('one line per problem, each naming its check', { timeout: 15 * MIN }, async () => {
    const second = { ...misspelled(), name: 'again' };
    second.steps = [...second.steps, { action: 'http_assert_status', description: 'API: misspelled too', extra: { expectd: 200 } }];
    const { r, written } = await build(withChecks([misspelled(), second]));
    assert.equal(r.status, 2, tail(r));
    const ps = problemLines(r);
    assert.equal(ps.filter((l) => l.startsWith('- checks[0] "smoke": ')).length, 1, r.stdout);
    assert.equal(ps.filter((l) => l.startsWith('- checks[1] "again": ')).length, 2, r.stdout);
    assert.ok(ps.some((l) => /^- checks\[1\] "again": steps\[3\]\.extra\.expectd:? unknown_param: /.test(l)), r.stdout);
    assert.deepEqual(written, []);
  });

  test('a block the app does not have exits 2 with the book\'s message', { timeout: 15 * MIN }, async () => {
    const c = { ...SMOKE, name: 'nosuch', steps: [{ action: 'todo_frobnicate', description: 'no such block', extra: {} }] };
    const { r, written } = await build(withChecks([c]));
    assert.equal(r.status, 2, tail(r));
    assert.ok(problemLines(r).some((l) => /^- checks\[0\] "nosuch": steps\[0\]\.action:? unknown_action: .*todo_frobnicate/.test(l)), r.stdout);
    assert.deepEqual(written, []);
  });

  test('a site block given css exits 2', { timeout: 15 * MIN }, async () => {
    const c = { ...SMOKE, name: 'styled', steps: [{ action: 'todo_create', description: 'UI: add a todo by selector', extra: { resource: 'todos', values: { Title: 'x' }, css: '.title' } }] };
    const { r, written } = await build(withChecks([c]));
    assert.equal(r.status, 2, tail(r));
    assert.ok(problemLines(r).some((l) => /^- checks\[0\] "styled": .*css/.test(l)), r.stdout);
    assert.deepEqual(written, []);
  });

  test('a bad check name exits 2 with validateHouseSpec\'s message; nothing is written', { timeout: 15 * MIN }, async () => {
    const { r, written } = await build(withChecks([{ ...SMOKE, name: '../x' }]));
    assert.equal(r.status, 2, tail(r));
    assert.ok(lines(r.stdout).includes('- checks[0]: name must match ^[a-z][a-z0-9_]{0,40}$'), r.stdout);
    assert.deepEqual(written, []);
  });
});

// - [ ] A spec with `checks` and no `--ui` exits 2 (the checks live in the stepper site). A stepper that cannot be run
//       exits 3 with `GATE FAILED (stepper validate)`.
test('a spec with checks and no --ui exits 2; nothing is written', { timeout: 15 * MIN }, async () => {
  const { r, written } = await build(withChecks([SMOKE]), []);
  assert.equal(r.status, 2, tail(r));
  assert.match(out2(r), /--ui/, 'the message should say the checks need --ui');
  assert.deepEqual(written, []);
});

test('a stepper that cannot be run exits 3 with GATE FAILED (stepper validate); nothing is written', { timeout: 15 * MIN }, async () => {
  const { r, written } = await build(withChecks([SMOKE]), ['--ui', 'todo'], { env: { STEPPER_DIR: join(tempDir('tr2-nostepper-'), 'missing') } });
  assert.equal(r.status, 3, tail(r));
  assert.match(out2(r), /GATE FAILED \(stepper validate\)/);
  assert.deepEqual(written, []);
});

function out2(r) { return `${r.stdout}${r.stderr}`; }

// - [ ] The seeded spec prompt shows the `Check` types (through `specTypes()`) and these book chapters, read at run time
//       with the target's name: `rules`, `site/<target>`, `block/http_request`, `block/http_assert_status`,
//       `block/http_assert_json`, `block/http_store`. It says the checks are the app's own and are not used to judge
//       it. The structured-output schema allows `checks`. If the book cannot be read, the seeded runner refuses
//       (exit 2) before any model call.
describe('the seeded spec prompt', () => {
  /** The first line of a chapter as the stepper's own book prints it. */
  const chapterHead = (chapter) => {
    const r = spawnSync(STEPPER_PYTHON, ['stepper/main.py', 'book', chapter], { cwd: STEPPER_DIR, encoding: 'utf8', env: { ...ENV, PYTHONDONTWRITEBYTECODE: '1' } });
    assert.equal(r.status, 0, `the stepper's own book ${chapter} should print: ${r.stderr}`);
    return lines(r.stdout.trim())[0];
  };
  const firstCall = async () => {
    const claude = fakeClaude([{ exit: 1 }]);
    const p = phase4Env(claude);
    const r = await node(RUN_SEEDED, ['todo', 'haiku'], { env: p.env, timeoutMs: 10 * MIN });
    const calls = claude.calls();
    assert.ok(calls.length >= 1, `the seeded runner should make its first call:\n${tail(r)}`);
    return calls[0];
  };

  test('shows the Check types and the book chapters, and says the checks are not used to judge the app', { timeout: 15 * MIN }, async () => {
    const { prompt } = await firstCall();
    assert.match(prompt, /export type Check = /, 'the prompt should show the Check type from src/http/spec.ts');
    assert.match(prompt, /export type CheckStep = /, 'the prompt should show the CheckStep type');
    for (const chapter of ['rules', 'block/http_request', 'block/http_assert_status', 'block/http_assert_json', 'block/http_store']) {
      assert.ok(prompt.includes(chapterHead(chapter)), `the prompt should show the book chapter ${chapter}`);
    }
    assert.match(prompt, /todo_create/, 'the prompt should show the book chapter site/todo, with the app\'s own blocks');
    assert.match(prompt, /not (be )?used to (judge|score)|never (be )?used to (judge|score)|not judged|never judged|not scored|never scored/i,
      'the prompt should say the checks are not used to judge the app');
  });

  test('the structured-output schema allows checks', { timeout: 15 * MIN }, async () => {
    const { schema } = await firstCall();
    assert.ok(schema && schema.properties && schema.properties.checks, 'the --json-schema should have a checks property');
    assert.ok(Object.hasOwn(schema.properties, 'resources'));
  });

  test('a book that cannot be read: exit 2 before any model call', { timeout: 15 * MIN }, async () => {
    const claude = fakeClaude([{ exit: 1 }]);
    const p = phase4Env(claude, { STEPPER_DIR: join(tempDir('tr2-nostepper-'), 'missing') });
    const r = await node(RUN_SEEDED, ['todo', 'haiku'], { env: p.env, timeoutMs: 10 * MIN });
    assert.equal(r.status, 2, tail(r));
    assert.equal(claude.calls().length, 0, 'no model call should be made');
  });
});

// - [ ] A spec without `checks` renders byte for byte as before (`src/render-golden.test.ts`).
// - [ ] The judge never reads an app's `stepper-site/` (unchanged), so checks never score.
// Both hold at the starting commit already, so no test here can tell built from not built; the project's own
// src/render-golden.test.ts holds the first.
