// Story 4: Use a custom action from the UI and the stepper
// Needs network (the CLI runs `npm install`), /home/claude/.stepper-venv, the stepper checkout and the browser.
// The app comes from the desk spec (helpers.mjs: Task with actions mark-done, reopen (label "Open again") and
// slow-touch, Memo with none) generated with `--ui desk`, with fixtures/task.custom.ts placed in the output
// folder first. Its stepper site is copied into a sandbox copy of the stepper checkout and driven with the
// stepper's own CLI, healing off. Which files hold the stepper code follows ticket 01's Answer (helpers.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ENV, LONG, PYTHON, assertAllActed, browse, copyInto, deskApp, deskSpec, dist, generate, generatedOnce, out, run,
  runWorkflow, startApp, stepAt, stepperSandbox, stepsText, ticket01Option, uniq,
} from './helpers.mjs';

const OPTION = ticket01Option();
const POM_CLASS = OPTION === 'B' ? 'ActionDetailPage' : 'DetailPage';

/** A stepper sandbox with the desk app's site installed, once per file. */
const sandbox = () => generatedOnce('sandbox', async () => {
  const { dir } = await deskApp();
  const s = stepperSandbox();
  copyInto(s, join(dir, 'stepper-site'));
  return s;
});

async function withApp(fn) {
  const { dir } = await deskApp();
  const app = await startApp(dir);
  try { return await fn(app); } finally { app.stop(); }
}

async function makeTask(app, extra = {}) {
  const r = await app.call('POST', '/tasks', { title: uniq('Task'), ...extra });
  assert.equal(r.status, 201, `creating a task should answer 201; got ${r.status} ${r.text}`);
  return r.body;
}

/** Runs `steps(task)` against a fresh app with one fresh task; returns { res, task, after: the task afterwards }. */
async function runSteps(steps, { dir } = {}) {
  const s = await sandbox();
  const appDir = dir ?? (await deskApp()).dir;
  const app = await startApp(appDir);
  try {
    const task = await makeTask(app);
    const res = await runWorkflow(s, { file: 'desk_acceptance', name: 'desk acceptance', steps: steps(task) }, { DESK_BASE_URL: `${app.base}/ui` });
    const after = (await app.call('GET', `/tasks/${task.id}`)).body;
    return { res, task, after };
  } finally { app.stop(); }
}
const actionStep = (extra) => ({ action: 'desk_action', description: `custom action ${extra.action}`, extra: { resource: 'tasks', ...extra } });

// - [ ] A resource with `get` and actions shows one `Button` per action in the detail page's header, named by
//       the action's `label` (default: its name split and capitalised, `mark-done` → `Mark done`), with
//       `data-testid="<p>-action-<name>"`.
test('the detail page shows one button per action, named by label or the capitalised name, with <p>-action-<name>', LONG, () => withApp(async (app) => {
  const t = await makeTask(app);
  const memo = (await app.call('POST', '/memos', { body: 'hi' })).body;
  await browse(app.base, `
    go('/ui/tasks/${t.id}')
    for testid, name in [('tasks-action-mark-done', 'Mark done'), ('tasks-action-reopen', 'Open again'), ('tasks-action-slow-touch', 'Slow touch')]:
        b = tid(testid)
        expect(b).to_have_count(1)
        expect(b).to_have_text(name)
        expect(page.get_by_role('button', name=name, exact=True)).to_have_count(1)
        if b.evaluate('e => e.tagName') != 'BUTTON':
            fail(testid + ' should be a button')
    go('/ui/memos/${memo.id}')
    expect(tid('memos-detail')).to_be_visible()
    if page.locator('[data-testid*="-action-"]').count() != 0:
        fail('a resource with no actions should show no action button')
  `);
}));

// - [ ] Clicking it sends `POST /<path>/<id>/<name>` with body `{}`; while it is pending the button is
//       disabled; on success the page shows the returned row; on failure the page shows the server's message in
//       `<p>-alert`, as other errors are shown.
test('clicking an action sends POST /<path>/<id>/<name> with {} and the page shows the returned row', LONG, () => withApp(async (app) => {
  const t = await makeTask(app);
  await browse(app.base, `
    go('/ui/tasks/${t.id}')
    expect(tid('tasks-detail')).to_contain_text(re.compile(r'Done\\s*No'))
    tid('tasks-action-mark-done').click()
    expect(tid('tasks-detail')).to_contain_text(re.compile(r'Done\\s*Yes'))
    sent = [r for r in api_requests if r['method'] == 'POST' and r['url'].endswith('/tasks/${t.id}/mark-done')]
    if len(sent) != 1:
        fail('one POST /tasks/<id>/mark-done should be sent; got ' + json.dumps(api_requests))
    elif json.loads(sent[0]['body'] or 'null') != {}:
        fail('the body should be {}; got ' + str(sent[0]['body']))
  `);
  assert.equal((await app.call('GET', `/tasks/${t.id}`)).body.done, true, 'the action should have run on the server');
}));

test('while the action is pending its button is disabled', LONG, () => withApp(async (app) => {
  const t = await makeTask(app);
  await browse(app.base, `
    go('/ui/tasks/${t.id}')
    b = tid('tasks-action-slow-touch')
    expect(b).to_be_enabled()
    b.click()
    expect(b).to_be_disabled(timeout=1500)
    expect(b).to_be_enabled(timeout=10000)
  `);
}));

test('a refused action shows the server\'s message in <p>-alert and the row is unchanged', LONG, () => withApp(async (app) => {
  const t = await makeTask(app);
  await browse(app.base, `
    go('/ui/tasks/${t.id}')
    tid('tasks-action-reopen').click()
    expect(tid('tasks-alert')).to_contain_text('${t.title} is already open')
  `);
  assert.deepEqual((await app.call('GET', `/tasks/${t.id}`)).body, t, 'the refused action should leave the row as it was');
}));

// - [ ] The generated stepper site has an `<app>_action` glue action (extra: `resource`, `id`, `action`, and
//       exactly one of `values` or `expect_error`). It opens the row's page (`DetailPage.open_row(row_id)`), clicks
//       the button with a new POM method `click_action(action) -> bool` ..., and passes only when the page then
//       shows `values` ... or, with `expect_error`, an error containing it .... It fails naming the action and
//       the POM method ... when the button is missing, the click did not land, or the outcome is not shown.
//       Where the code lives depends on ticket 01's Answer ...
test('python stepper/main.py actions --site <app> lists <app>_action', LONG, async () => {
  const s = await sandbox();
  const r = await run(PYTHON, ['stepper/main.py', 'actions', '--site', 'desk'], { cwd: s, env: { ...ENV, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(r.status, 0, out(r).slice(-3000));
  assert.ok(out(r).includes('desk_action'), `actions --site desk should list desk_action; got:\n${out(r).slice(-3000)}`);
});

test(`click_action(action) is a method of the site's ${POM_CLASS} where ticket 01's option ${OPTION} puts it`, LONG, async () => {
  const s = await sandbox();
  const { dir } = await deskApp();
  const mod = OPTION === 'B' ? 'poms.desk.pages.action_page' : 'poms.desk.pages.base_page';
  const glue = OPTION === 'B' ? 'custom_actions.py' : 'resource_actions.py';
  const script = `
import importlib, inspect
m = importlib.import_module(${JSON.stringify(mod)})
cls = getattr(m, ${JSON.stringify(POM_CLASS)})
base = importlib.import_module('poms.desk.pages.base_page').DetailPage
assert issubclass(cls, base), '${POM_CLASS} should be (or subclass) DetailPage'
assert 'action' in inspect.signature(cls.click_action).parameters, 'click_action should take action'
assert inspect.iscoroutinefunction(cls.click_action), 'click_action should be async, like every POM method'
print('ok')
`;
  const r = await run(PYTHON, ['-c', script], { cwd: s, env: { ...ENV, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(r.status, 0, `${POM_CLASS}.click_action should exist in ${mod}:\n${out(r).slice(-3000)}`);
  const text = readFileSync(join(dir, 'stepper-site', 'stepper', 'sites', 'desk', 'pages', glue), 'utf8');
  assert.match(text, /desk_action|__app___action/, `desk_action should live in ${glue}`);
  if (OPTION === 'B') {
    // Option B: the three files exist only in apps whose spec declares an action.
    const { buildApiModel } = dist('http/generate.js');
    const { renderWeb } = dist('web/render.js');
    const files = ['stepper-site/poms/desk/pages/action_page.py', 'stepper-site/stepper/sites/desk/pages/custom_actions.py', 'src/web/runtime/action-detail-page.tsx'];
    const withActions = renderWeb(buildApiModel(deskSpec()), 'desk');
    const without = renderWeb(buildApiModel(deskSpec({ actions: false })), 'desk');
    for (const f of files) {
      assert.ok(withActions.has(f), `an app whose spec declares an action should get ${f}`);
      assert.ok(!without.has(f), `an app whose spec declares no action should not get ${f}`);
    }
  }
});

test('<app>_action with values clicks the button and passes when the page shows them', LONG, async () => {
  const { res, after } = await runSteps((t) => [actionStep({ id: t.id, action: 'mark-done', values: { Done: true } })]);
  assertAllActed(res, 'desk_action mark-done');
  assert.equal(after.done, true, 'the action should have run on the server');
});

test('<app>_action with expect_error passes when the page shows an error containing it, and the row is unchanged', LONG, async () => {
  const { res, task, after } = await runSteps((t) => [actionStep({ id: t.id, action: 'reopen', expect_error: 'is already open' })]);
  assertAllActed(res, 'desk_action reopen expecting an error');
  assert.deepEqual(after, task, 'the refused action should leave the row as it was');
});

test('<app>_action fails naming the action when the values are not shown afterwards', LONG, async () => {
  const { res } = await runSteps((t) => [actionStep({ id: t.id, action: 'mark-done', values: { Done: false } })]);
  const step = stepAt(res, 0);
  assert.equal(step.status, 'failed', stepsText(res));
  assert.match(step.error ?? '', /desk_action/, stepsText(res));
  assert.equal(res.status, 1, 'the stepper should exit 1');
});

test('<app>_action with expect_error fails when the action succeeds', LONG, async () => {
  const { res } = await runSteps((t) => [actionStep({ id: t.id, action: 'mark-done', expect_error: 'nope' })]);
  const step = stepAt(res, 0);
  assert.equal(step.status, 'failed', stepsText(res));
  assert.match(step.error ?? '', /desk_action/, stepsText(res));
});

test('<app>_action needs exactly one of values or expect_error', LONG, async () => {
  const { res } = await runSteps((t) => [
    actionStep({ id: t.id, action: 'mark-done' }),
    actionStep({ id: t.id, action: 'mark-done', values: { Done: true }, expect_error: 'x' }),
  ].map((s) => ({ ...s, continue_on_failure: true })));
  for (const i of [0, 1]) {
    const step = stepAt(res, i);
    assert.equal(step.status, 'failed', `step ${i}: ${stepsText(res)}`);
    assert.match(step.error ?? '', /desk_action/, stepsText(res));
  }
});

test(`<app>_action fails naming ${POM_CLASS}.click_action() when the button is missing`, LONG, async () => {
  // The stepper site knows mark-done (it came from the desk spec), but the app it drives was generated from
  // the same spec without actions, so the page has no button.
  const bare = await generatedOnce('bare', () => generate(deskSpec({ actions: false }), { ui: 'desk' }));
  const { res, after, task } = await runSteps((t) => [actionStep({ id: t.id, action: 'mark-done', values: { Done: true } })], { dir: bare.dir });
  const step = stepAt(res, 0);
  assert.equal(step.status, 'failed', stepsText(res));
  assert.ok((step.error ?? '').includes('desk_action'), `the error should name desk_action: ${step.error}`);
  assert.ok((step.error ?? '').includes(`${POM_CLASS}.click_action()`), `the error should name ${POM_CLASS}.click_action(): ${step.error}`);
  assert.deepEqual(after, task, 'nothing should have changed');
});

test('<app>_action on a resource without that action fails listing the known actions', LONG, async () => {
  const { res } = await runSteps((t) => [actionStep({ id: t.id, action: 'archive', values: { Done: true } })]);
  const step = stepAt(res, 0);
  assert.equal(step.status, 'failed', stepsText(res));
  for (const a of ['desk_action', 'mark-done', 'reopen', 'slow-touch']) assert.ok((step.error ?? '').includes(a), `the error should name ${a}: ${step.error}`);
});
