// Story 4: Drive the generated UI from stepper actions
// Needs network (the CLI runs `npm install`), /home/claude/.stepper-venv, the stepper checkout and the
// browser. The generated site (`<app>/stepper-site/`) is copied into a sandbox copy of the stepper checkout
// and driven with the stepper's own CLI, healing off. The app comes from fixtures/shop.spec.json (`--ui shop`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ENV, LONG, PYTHON, assertAllActed, copyInto, freshApp, installHttpDomain, makePlayer, makeTeam, out, readJson,
  run, runWorkflow, stepAt, stepperSandbox, stepsText, uiApp,
} from './helpers.mjs';

const ACTIONS = ['open_list', 'create', 'edit', 'open_detail', 'assert_detail', 'delete', 'counter', 'assert_row'].map((a) => `shop_${a}`);

/** A sandbox with the generated site installed. */
async function siteSandbox() {
  const { dir } = await uiApp();
  const sandbox = stepperSandbox();
  copyInto(sandbox, join(dir, 'stepper-site'));
  return { sandbox, dir };
}

/**
 * Runs steps against a fresh app: prepare(app) makes data first, after(app, res) checks the app's state before
 * it stops. Returns { res, ctx, checked }.
 */
async function runSteps(steps, prepare = async () => ({}), after = async () => undefined) {
  const { sandbox } = await siteSandbox();
  const app = await freshApp();
  try {
    const ctx = await prepare(app);
    const list = typeof steps === 'function' ? steps(ctx) : steps;
    const res = await runWorkflow(sandbox, { file: 'shop_acceptance', name: 'shop acceptance', steps: list }, { SHOP_BASE_URL: `${app.base}/ui` });
    const checked = await after(app, res);
    return { res, ctx, checked };
  } finally { app.stop(); }
}

const filesUnder = (d) => (existsSync(d) ? readdirSync(d, { recursive: true }).map(String) : []);
const textUnder = (d) => filesUnder(d).filter((f) => f.endsWith('.py')).map((f) => readFileSync(join(d, f), 'utf8')).join('\n');

// - [ ] A `--ui <name>` app has `stepper-site/poms/<name>/` and `stepper-site/stepper/sites/<name>/` following
//       the stepper's three layers: `Locator` objects (label or role first, `data-testid` css fallback),
//       `GlueAction` subclasses that build POMs with `_build_pom`, `register.py`, and `config.py` whose
//       `load_settings()` reads `<NAME>_BASE_URL`.
test('a --ui app has stepper-site/poms/<name>/ and stepper-site/stepper/sites/<name>/ in the stepper\'s three layers', LONG, async () => {
  const { dir } = await uiApp();
  const poms = join(dir, 'stepper-site', 'poms', 'shop');
  const site = join(dir, 'stepper-site', 'stepper', 'sites', 'shop');
  assert.ok(existsSync(poms), 'stepper-site/poms/shop/ should exist');
  assert.ok(existsSync(join(site, 'register.py')), 'stepper-site/stepper/sites/shop/register.py should exist');
  const pomText = textUnder(poms);
  assert.match(pomText, /\bLocator\b/, 'the POMs should use Locator objects');
  assert.match(pomText, /data-testid/, 'the Locators should fall back to a data-testid css selector');
  const siteText = textUnder(site);
  assert.match(siteText, /\bGlueAction\b/, 'the glue actions should subclass GlueAction');
  assert.match(siteText, /\b_build_pom\b/, 'the glue actions should build POMs with _build_pom');
  assert.ok([...filesUnder(poms).map((f) => join(poms, f)), ...filesUnder(site).map((f) => join(site, f))].some((f) => f.endsWith('config.py')),
    'the site should have a config.py');
});

test('the site\'s load_settings() reads <NAME>_BASE_URL', LONG, async () => {
  const { sandbox } = await siteSandbox();
  const url = 'http://127.0.0.1:65000/ui-from-env';
  const script = `
import importlib
for mod in ('poms.shop.config', 'stepper.sites.shop.config'):
    try:
        m = importlib.import_module(mod)
    except ModuleNotFoundError:
        continue
    if hasattr(m, 'load_settings'):
        print(repr(m.load_settings()))
        break
else:
    raise SystemExit('no config.py with load_settings() in poms/shop or stepper/sites/shop')
`;
  const r = await run(PYTHON, ['-c', script], { cwd: sandbox, env: { ...ENV, SHOP_BASE_URL: url, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(r.status, 0, out(r));
  assert.ok(r.stdout.includes(url), `load_settings() should carry SHOP_BASE_URL; got ${r.stdout}`);
});

// - [ ] Installed in a stepper checkout, `python stepper/main.py actions --site <name>` lists the actions in
//       Interfaces, and the stepper's own rule tests (failure propagation, action descriptions, page-module
//       conventions) still pass.
test('python stepper/main.py actions --site <name> lists the actions in Interfaces', LONG, async () => {
  const { sandbox } = await siteSandbox();
  const r = await run(PYTHON, ['stepper/main.py', 'actions', '--site', 'shop'], { cwd: sandbox, env: { ...ENV, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(r.status, 0, out(r).slice(-3000));
  for (const a of ACTIONS) assert.ok(out(r).includes(a), `actions --site shop should list ${a}; got:\n${out(r).slice(-3000)}`);
});

test('with the site and the http domain installed, the stepper\'s own rule tests still pass', LONG, async () => {
  const { sandbox } = await siteSandbox();
  installHttpDomain(sandbox);
  const tests = ['test_failure_propagation.py', 'test_action_descriptions.py', 'test_page_module_conventions.py'].map((t) => `stepper/tests/unit/${t}`);
  const r = await run(PYTHON, ['-m', 'pytest', '-q', ...tests], { cwd: sandbox, env: { ...ENV, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(r.status, 0, `the stepper's rule tests should pass with the site installed:\n${out(r).slice(-4000)}`);
});

// - [ ] A generated smoke workflow (`stepper/sites/<name>/workflows/<name>_smoke.json`) that creates, opens,
//       edits (when possible) and deletes a row of every resource passes with healing off.
test('the generated smoke workflow covers every resource and passes with healing off', LONG, async () => {
  const { dir } = await uiApp();
  const file = join(dir, 'stepper-site', 'stepper', 'sites', 'shop', 'workflows', 'shop_smoke.json');
  assert.ok(existsSync(file), 'stepper-site/stepper/sites/shop/workflows/shop_smoke.json should exist');
  const smoke = readJson(file);
  const steps = JSON.stringify(smoke.steps ?? []);
  for (const p of ['teams', 'players', 'memos', 'secrets']) {
    assert.ok(steps.includes(`"resource":"${p}"`), `the smoke workflow should touch ${p}`);
  }
  for (const a of ['shop_create', 'shop_open_detail', 'shop_edit', 'shop_delete']) assert.ok(steps.includes(`"${a}"`), `the smoke workflow should use ${a}`);
  const { sandbox } = await siteSandbox();
  const app = await freshApp();
  try {
    const res = await runWorkflow(sandbox, join(sandbox, 'stepper', 'sites', 'shop', 'workflows', 'shop_smoke.json'), { SHOP_BASE_URL: `${app.base}/ui` });
    assertAllActed(res, 'shop_smoke');
  } finally { app.stop(); }
});

test('every action in Interfaces acts on the generated UI from a workflow, with healing off', LONG, async () => {
  const { res, checked } = await runSteps([
    { action: 'shop_open_list', description: 'teams list', extra: { resource: 'teams' } },
    { action: 'shop_create', description: 'a team', extra: { resource: 'teams', values: { Name: 'Lions', code: 'L-1', NOTES: 'roar', Active: true }, store_id_as: 'team_id' } },
    { action: 'shop_assert_detail', description: 'team shown', extra: { resource: 'teams', values: { name: 'Lions', Code: 'L-1' } } },
    { action: 'shop_edit', description: 'rename', extra: { resource: 'teams', id: '{{team_id}}', values: { Name: 'Lions FC' } } },
    { action: 'shop_assert_detail', description: 'renamed', extra: { resource: 'teams', values: { Name: 'Lions FC' } } },
    { action: 'shop_create', description: 'a player', extra: { resource: 'players', values: { Name: 'Ada', Email: 'ada@example.com', Age: 30, Height: 1.7, Team: 'Lions FC' }, store_id_as: 'player_id' } },
    { action: 'shop_counter', description: 'score twice', extra: { resource: 'players', id: '{{player_id}}', amount: 2 } },
    { action: 'shop_assert_detail', description: 'two goals', extra: { resource: 'players', values: { Goals: 2 } } },
    { action: 'shop_open_detail', description: 'the team', extra: { resource: 'teams', id: '{{team_id}}' } },
    { action: 'shop_assert_row', description: 'the team lists the player', extra: { resource: 'players', values: { Name: 'Ada' } } },
    { action: 'shop_open_list', description: 'players named Ada', extra: { resource: 'players', filters: { Name: 'Ada' } } },
    { action: 'shop_assert_row', description: 'Ada is listed', extra: { resource: 'players', values: { name: 'Ada', team: 'Lions FC' } } },
    { action: 'shop_create', description: 'second team', extra: { resource: 'teams', values: { Name: 'Tigers', Code: 'T-1' } } },
    { action: 'shop_create', description: 'third team', extra: { resource: 'teams', values: { Name: 'Bears', Code: 'B-1' } } },
    { action: 'shop_open_list', description: 'teams page 2', extra: { resource: 'teams', page: 2 } },
    { action: 'shop_delete', description: 'delete the player', extra: { resource: 'players', id: '{{player_id}}' } },
    { action: 'shop_assert_row', description: 'Ada is gone', extra: { resource: 'players', values: { Name: 'Ada' }, present: false } },
  ], undefined, async (app) => ({ teams: (await app.call('GET', '/teams?limit=2')).body, players: (await app.call('GET', '/players')).body }));
  assertAllActed(res, 'a workflow using every shop_ action');
  assert.equal(checked.players.length, 0, 'the player should be deleted');
});

// - [ ] An action that did not act fails the step, naming the action and what was missing (an absent
//       control, a form that did not submit, a row that is still there after delete).
test('an action given a control that is absent fails the step, naming the action and the control', LONG, async () => {
  const { res } = await runSteps([
    { action: 'shop_create', description: 'no such field', extra: { resource: 'teams', values: { Name: 'X', Code: 'X', Nosuchfield: 'x' } } },
  ]);
  const step = stepAt(res, 0);
  assert.equal(step.status, 'failed', stepsText(res));
  assert.match(step.error ?? '', /shop_create/, stepsText(res));
  assert.match(step.error ?? '', /nosuchfield/i, stepsText(res));
  assert.equal(res.status, 1);
});

test('a create whose form did not submit fails the step, naming the action', LONG, async () => {
  const { res } = await runSteps([
    { action: 'shop_create', description: 'blank name', extra: { resource: 'teams', values: { Name: '', Code: 'X' } } },
  ]);
  const step = stepAt(res, 0);
  assert.equal(step.status, 'failed', stepsText(res));
  assert.match(step.error ?? '', /shop_create/, stepsText(res));
});

test('a delete whose row is still there afterwards fails the step, naming the action', LONG, async () => {
  const { res, checked } = await runSteps(
    (c) => [{ action: 'shop_delete', description: 'refused delete', extra: { resource: 'teams', id: c.teamId } }],
    async (a) => { const t = await makeTeam(a); await makePlayer(a, t.id); return { teamId: t.id }; },
    async (a) => (await a.call('GET', '/teams')).body.items.length,
  );
  const step = stepAt(res, 0);
  assert.equal(step.status, 'failed', stepsText(res));
  assert.match(step.error ?? '', /shop_delete/, stepsText(res));
  assert.equal(checked, 1, 'the refused team should still be there');
});

test('opening the detail of a row that does not exist fails the step, naming the action', LONG, async () => {
  const { res } = await runSteps([
    { action: 'shop_open_detail', description: 'missing row', extra: { resource: 'teams', id: 'no-such-id' } },
  ]);
  const step = stepAt(res, 0);
  assert.equal(step.status, 'failed', stepsText(res));
  assert.match(step.error ?? '', /shop_open_detail/, stepsText(res));
});

test('create with expect_error passes when the error is shown and nothing was created', LONG, async () => {
  const { res, checked } = await runSteps(
    () => [{ action: 'shop_create', description: 'duplicate name', extra: { resource: 'teams', values: { Name: 'Only One', Code: 'Z' }, expect_error: true } }],
    async (a) => { await makeTeam(a, { name: 'Only One' }); return {}; },
    async (a) => (await a.call('GET', '/teams')).body.total,
  );
  assertAllActed(res, 'create with expect_error on a duplicate');
  assert.equal(checked, 1, 'nothing should be created');
});
