// Edge cases (spec.md § Edge cases), one or more tests per row.
// Needs network (the CLI runs `npm install`), /home/claude/.stepper-venv, the stepper checkout and the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ENV, FIXTURES, LONG, PFU_NAME, REPO, REPO_TARBALL, SHOP_SPEC, TODOS_SPEC, assertAllActed, assertJsonError,
  assertPhase1Files, browse, copyInto, freePort, freshApp, generatePlain, generateUi, gitStatus, installHttpDomain,
  lastLine, listFiles, makePlayer, makeTeam, out, run, runAndInterrupt, runCli, runWorkflow, startApp, stepAt,
  stepperGitSandbox, stepperSandbox, stepsText, tempDir, uiApp, withStepperLock, writeJson,
} from './helpers.mjs';

const STEPPER_MJS = join(REPO, 'trial', 'stepper.mjs');

async function withShop(fn) {
  const app = await freshApp(SHOP_SPEC, 'shop');
  try { return await fn(app); } finally { app.stop(); }
}

/** Runs shop_ steps against a fresh shop app with the generated site in a sandbox; after(app) runs before it stops. */
async function shopWorkflow(prepare, steps, after = async () => undefined) {
  const { dir } = await uiApp(SHOP_SPEC, 'shop');
  const sandbox = stepperSandbox();
  copyInto(sandbox, join(dir, 'stepper-site'));
  const app = await startApp(dir);
  try {
    const ctx = await prepare(app);
    const res = await runWorkflow(sandbox, { file: 'shop_edge', name: 'shop edge', steps: steps(ctx) }, { SHOP_BASE_URL: `${app.base}/ui` });
    return { res, checked: await after(app, ctx) };
  } finally { app.stop(); }
}

const httpWf = (steps) => ({ file: 'http_edge', name: 'http edge', domain: 'http', steps });

// | Spec without `--ui` | Output and gate exactly as Phase 1 | 01 |
test('a spec without --ui: output and gate exactly as Phase 1 (GET / stays a JSON 404), while --ui redirects it', LONG, async () => {
  const ui = await uiApp(TODOS_SPEC, 'todo');
  const uiServer = await startApp(ui.dir);
  try {
    const root = await uiServer.call('GET', '/');
    assert.equal(root.status, 302, 'with --ui, GET / should redirect to /ui/');
  } finally { uiServer.stop(); }
  const plain = await generatePlain(TODOS_SPEC);
  assertPhase1Files(plain.dir, 'todos');
  assert.equal(plain.stdout.trim(), `ok: 1 resources, strict tsc clean, generated tests passed -> ${plain.dir}`);
  const app = await startApp(plain.dir);
  try {
    assertJsonError(await app.call('GET', '/'), 404, 'GET / without --ui');
    assertJsonError(await app.call('GET', '/ui/'), 404, 'GET /ui/ without --ui');
  } finally { app.stop(); }
});

// | `--ui` name invalid or reserved; resource path `ui` | Exit 2 with a message, nothing written | 01 |
test('--ui name invalid or reserved, or a resource path "ui": exit 2 with a message, nothing written', LONG, async () => {
  const cases = [
    [TODOS_SPEC, 'Bad-Name'],
    [TODOS_SPEC, 'saucedemo'],
    [join(FIXTURES, 'ui-path.spec.json'), 'pages'],
  ];
  const results = await Promise.all(cases.map(async ([spec, name]) => {
    const dir = join(tempDir(), 'app');
    return { name, dir, r: await runCli([spec, dir, '--ui', name]) };
  }));
  for (const { name, dir, r } of results) {
    assert.equal(r.status, 2, `--ui ${name} should exit 2; got ${r.status}\n${out(r).slice(-1000)}`);
    assert.ok(out(r).trim(), 'a message should be printed');
    assert.ok(!existsSync(dir) || listFiles(dir).length === 0, `--ui ${name}: nothing should be written`);
  }
});

// | Tarball changed (`PFU_TARBALL` pointing at a changed copy, or the repo file edited) | CLI exits 2 naming the expected and actual sha256, nothing written | 01 |
test('PFU_TARBALL pointing at a truncated copy: exit 2 naming the expected and actual sha256, nothing written', LONG, async () => {
  assert.ok(existsSync(REPO_TARBALL), `the repo should hold ${REPO_TARBALL}`);
  const { createHash } = await import('node:crypto');
  const whole = readFileSync(REPO_TARBALL);
  const cut = whole.subarray(0, whole.length - 1);
  const copy = join(tempDir(), PFU_NAME);
  writeFileSync(copy, cut);
  const expected = createHash('sha256').update(whole).digest('hex');
  const actual = createHash('sha256').update(cut).digest('hex');
  const dir = join(tempDir(), 'app');
  const r = await runCli([TODOS_SPEC, dir, '--ui', 'todo'], { env: { ...ENV, PFU_TARBALL: copy } });
  assert.equal(r.status, 2, `the CLI should exit 2; got ${r.status}\n${out(r).slice(-1000)}`);
  assert.ok(out(r).includes(expected) && out(r).includes(actual), `the output should name ${expected} and ${actual}; got:\n${out(r)}`);
  assert.ok(!existsSync(dir) || listFiles(dir).length === 0, 'nothing should be written');
});

// | `/ui/..%2f...`, `/ui/%2e%2e/...`, `/ui/assets/missing.js` | Never a file outside `dist/web`; missing asset is 404 JSON | 01 |
test('encoded traversal under /ui/ never returns a file outside dist/web; a missing asset is 404 JSON', LONG, async () => {
  const { dir } = await uiApp(TODOS_SPEC, 'todo');
  const app = await startApp(dir);
  try {
    assert.equal((await app.call('GET', '/ui/')).status, 200, 'GET /ui/ should answer 200');
    assertJsonError(await app.call('GET', '/ui/assets/missing.js'), 404, 'GET /ui/assets/missing.js');
    const secrets = ['package.json', 'src/server/app.ts', 'tsconfig.json'].map((f) => readFileSync(join(dir, f), 'utf8'));
    const paths = [
      '/ui/..%2fpackage.json', '/ui/%2e%2e/package.json', '/ui/%2e%2e%2fpackage.json', '/ui/assets/..%2f..%2f..%2fpackage.json',
      '/ui/..%2f..%2fpackage.json', '/ui/%2e%2e/%2e%2e/package.json', '/ui/..%5cpackage.json', '/ui/..%2fsrc%2fserver%2fapp.ts',
      '/ui/..%2ftsconfig.json', '/ui/assets/%2e%2e/%2e%2e/%2e%2e/tsconfig.json',
    ];
    for (const p of paths) {
      const r = await app.rawGet(p);
      for (const s of secrets) assert.notEqual(r.text, s, `GET ${p} must not return a file outside dist/web`);
      assert.ok(!r.text.includes('"dependencies"') && !r.text.includes('compilerOptions'), `GET ${p} must not leak a file; got ${r.status} ${r.text.slice(0, 200)}`);
    }
  } finally { app.stop(); }
});

// | UI not built (`dist/web` missing) | `/ui/` is 404 JSON; the API still works | 01 |
test('with dist/web missing, /ui/ is 404 JSON and the API still works', LONG, async () => {
  const { dir } = await generateUi(TODOS_SPEC, 'todo');
  assert.ok(existsSync(join(dir, 'dist', 'web')), 'the gate should have built dist/web');
  renameSync(join(dir, 'dist', 'web'), join(dir, 'dist', 'web-moved-away'));
  const app = await startApp(dir);
  try {
    assertJsonError(await app.call('GET', '/ui/'), 404, 'GET /ui/ without dist/web');
    const list = await app.call('GET', '/todos');
    assert.equal(list.status, 200);
    assert.deepEqual(list.body, []);
    assert.equal((await app.call('POST', '/todos', { title: 'still works' })).status, 201);
  } finally { app.stop(); }
});

// | Resource without `get`, `list`, `replace`/`update` or `delete` | That page or button is not generated; links to it are left out | 02 |
test('a resource without get, list, replace/update or delete has no such page or button, and no links to it', LONG, () => withShop(async (app) => {
  const memo = await app.call('POST', '/memos', { text: 'a memo' });
  const secret = await app.call('POST', '/secrets', { label: 'a secret' });
  const team = await makeTeam(app);
  assert.equal(memo.status, 201);
  assert.equal(secret.status, 201);
  await browse(app.base, `
    go('/ui/teams/${team.id}')
    expect(tid('teams-edit')).to_be_visible()
    expect(tid('teams-delete')).to_be_visible()
    for p in ['teams', 'players', 'memos']:
        expect(tid('nav-' + p)).to_be_visible()
    expect(tid('nav-secrets')).to_have_count(0)
    expect(page.locator('a[href$="/ui/secrets"], a[href$="/ui/secrets/"]')).to_have_count(0)
    go('/ui/memos')
    expect(tid('memos-row-${memo.body.id}')).to_be_visible()
    expect(page.locator('a[href*="/ui/memos/${memo.body.id}"]')).to_have_count(0)
    expect(tid('memos-delete')).to_have_count(0)
    expect(tid('memos-edit')).to_have_count(0)
    go('/ui/secrets/${secret.body.id}')
    expect(tid('secrets-detail')).to_contain_text('a secret')
    expect(tid('secrets-delete')).to_be_visible()
    expect(tid('secrets-edit')).to_have_count(0)
    expect(page.locator('a[href*="/edit"]')).to_have_count(0)
  `);
}));

// | Form value fails zod (blank required string, number out of range, bad email) | `#<p>-field-<f>-error` holds the message, the control has `aria-invalid="true"` and `aria-describedby` naming it, no request sent | 02 |
test('form values that fail zod: each field shows its message, aria-invalid and aria-describedby, and no request is sent', LONG, () => withShop(async (app) => {
  const team = await makeTeam(app);
  await browse(app.base, `
    go('/ui/players/new')
    tid('players-field-name').fill('   ')
    tid('players-field-email').fill('not-an-email')
    tid('players-field-age').fill('5')
    tid('players-field-height').fill('1.8')
    tid('players-field-teamId').select_option(value='${team.id}')
    tid('players-submit').click()
    for f, msg in [('name', 'name must not be blank'), ('email', 'email must be an email'), ('age', 'age must be at least 10')]:
        c = tid('players-field-' + f)
        expect(c).to_have_attribute('aria-invalid', 'true')
        expect(c).to_have_attribute('aria-describedby', re.compile(r'(^|\\s)players-field-' + f + r'-error(\\s|$)'))
        expect(page.locator('#players-field-' + f + '-error')).to_have_text(msg)
    expect(tid('players-field-height')).not_to_have_attribute('aria-invalid', 'true')
    page.wait_for_timeout(500)
    sent = [r for r in api_requests if r['method'] != 'GET']
    if sent:
        fail('no request should be sent; sent %r' % sent)
  `);
  assert.equal((await app.call('GET', '/players')).body.length, 0, 'no player should be created');
}));

// | Server answers 409 (duplicate unique, restrict delete, counter past floor) | Form or page `Alert` with the server's message; data unchanged | 02 |
test('409 on an edit (duplicate unique) shows the server\'s message in the form Alert; data unchanged', LONG, () => withShop(async (app) => {
  const a = await makeTeam(app, { name: 'Taken Name' });
  const b = await makeTeam(app, { name: 'Free Name' });
  await browse(app.base, `
    st, refusal = api('PATCH', '/teams/${b.id}', {'name': 'Taken Name'})
    if st != 409:
        fail('fixture: a duplicate name should be 409; got %r' % st)
    go('/ui/teams/${b.id}/edit')
    tid('teams-field-name').fill('Taken Name')
    tid('teams-submit').click()
    expect(tid('teams-form-error')).to_contain_text(refusal['error'])
    expect(page.get_by_role('alert')).to_contain_text(refusal['error'])
  `);
  assert.equal((await app.call('GET', `/teams/${b.id}`)).body.name, 'Free Name');
  assert.equal((await app.call('GET', `/teams/${a.id}`)).body.name, 'Taken Name');
}));

test('409 on delete (restrict) and on a counter past its floor show the server\'s message in an Alert; data unchanged', LONG, () => withShop(async (app) => {
  const team = await makeTeam(app);
  const player = await makePlayer(app, team.id);
  await browse(app.base, `
    go('/ui/teams/${team.id}')
    tid('teams-delete').click()
    tid('teams-confirm-delete').click()
    st, refusal = api('DELETE', '/teams/${team.id}')
    if st != 409:
        fail('fixture: restrict delete should be 409; got %r' % st)
    expect(page.get_by_role('alert')).to_contain_text(refusal['error'])
    go('/ui/players/${player.id}')
    tid('players-counter-score-input').fill('-1')
    tid('players-counter-score-button').click()
    st, floor = api('POST', '/players/${player.id}/score', {'by': -1})
    if st != 409:
        fail('fixture: going below the floor should be 409; got %r' % st)
    expect(page.get_by_role('alert')).to_contain_text(floor['error'])
  `);
  assert.equal((await app.call('GET', `/teams/${team.id}`)).status, 200);
  assert.equal((await app.call('GET', `/players/${player.id}`)).body.goals, 0);
}));

// | Number field typed as text (`12abc`) | Field error, no request | 02 |
test('a number field typed as text (12abc) shows a field error and sends no request', LONG, () => withShop(async (app) => {
  const team = await makeTeam(app);
  await browse(app.base, `
    go('/ui/players/new')
    tid('players-field-name').fill('Ada')
    tid('players-field-email').fill('ada@example.com')
    tid('players-field-age').fill('30')
    tid('players-field-teamId').select_option(value='${team.id}')
    h = tid('players-field-height')
    try:
        h.fill('12abc')
    except Exception:
        h.click()
        page.keyboard.type('12abc')
    tid('players-submit').click()
    expect(h).to_have_attribute('aria-invalid', 'true')
    expect(page.locator('#players-field-height-error')).not_to_have_text('')
    page.wait_for_timeout(500)
    sent = [r for r in api_requests if r['method'] != 'GET']
    if sent:
        fail('no request should be sent; sent %r' % sent)
  `);
  assert.equal((await app.call('GET', '/players')).body.length, 0, 'no player should be created');
}));

// | Ref select when the parent list is paginated | Options loaded page by page up to the parent's `maxLimit` | 02 |
test('a ref select whose parent list is paginated offers every parent row, loaded page by page', LONG, () => withShop(async (app) => {
  const teams = [];
  for (let i = 0; i < 5; i++) teams.push(await makeTeam(app));
  await browse(app.base, `
    go('/ui/players/new')
    sel = tid('players-field-teamId')
    for t in ${JSON.stringify(teams.map((t) => t.name))}:
        expect(sel.locator('option', has_text=t)).to_have_count(1)
    lists = [r['url'] for r in api_requests if r['method'] == 'GET' and re.search(r'/teams(\\?|$)', r['url'])]
    for u in lists:
        m = re.search(r'[?&]limit=(\\d+)', u)
        if m and int(m.group(1)) > 2:
            fail('the parent list should be asked for at most maxLimit (2) rows a page; asked %s' % u)
    if len(lists) < 3:
        fail('5 teams at 2 a page need at least 3 list requests; sent %r' % lists)
  `);
}));

// | `http_request` to an unreachable app | Step fails naming the URL and the error | 03 |
test('http_request to an unreachable app fails the step naming the URL and the error', LONG, async () => {
  const sandbox = stepperSandbox();
  installHttpDomain(sandbox);
  const port = await freePort();
  const res = await runWorkflow(sandbox, httpWf([
    { action: 'http_request', description: 'nobody home', extra: { method: 'GET', path: '/todos' } },
  ]), { STEPPER_HTTP_BASE_URL: `http://127.0.0.1:${port}`, STEPPER_HTTP_TIMEOUT: '3' });
  const step = stepAt(res, 0);
  assert.equal(step.status, 'failed', stepsText(res));
  assert.ok((step.error ?? '').includes(`http://127.0.0.1:${port}/todos`), `the error should name the URL; ${stepsText(res)}`);
  assert.match(step.error ?? '', /refused|connect|unreachable|errno|error/i, stepsText(res));
});

// | Unresolved `{{name}}` in an http step | Step fails naming the missing name (as the db domain does) | 03 |
test('an unresolved {{name}} in an http step fails the step naming the missing name', LONG, async () => {
  const sandbox = stepperSandbox();
  installHttpDomain(sandbox);
  const { dir } = await uiApp(TODOS_SPEC, 'todo');
  const app = await startApp(dir);
  try {
    const res = await runWorkflow(sandbox, httpWf([
      { action: 'http_request', description: 'unknown id', extra: { method: 'GET', path: '/todos/{{never_stored_id}}' } },
    ]), { STEPPER_HTTP_BASE_URL: app.base });
    const step = stepAt(res, 0);
    assert.equal(step.status, 'failed', stepsText(res));
    assert.match(step.error ?? '', /never_stored_id/, stepsText(res));
  } finally { app.stop(); }
});

// | A path already present in `STEPPER_DIR` | `trial/stepper.mjs install` refuses before copying anything | 03 |
test('trial/stepper.mjs install refuses before copying anything when a path is already present', LONG, () => withStepperLock(async () => {
  assert.ok(existsSync(STEPPER_MJS), 'trial/stepper.mjs should exist');
  const stepperDir = stepperGitSandbox();
  mkdirSync(join(stepperDir, 'stepper', 'sites', 'http'), { recursive: true });
  writeFileSync(join(stepperDir, 'stepper', 'sites', 'http', 'session.py'), '# already here\n');
  const before = gitStatus(stepperDir);
  const r = await run(process.execPath, [STEPPER_MJS, 'install', 'stepper-ext'], { env: { ...ENV, STEPPER_DIR: stepperDir } });
  assert.notEqual(r.status, 0, `install should refuse:\n${out(r)}`);
  assert.equal(gitStatus(stepperDir), before, 'install should copy nothing when it refuses');
  assert.equal(readFileSync(join(stepperDir, 'stepper', 'sites', 'http', 'session.py'), 'utf8'), '# already here\n');
}));

test('trial/stepper.mjs install then remove leaves STEPPER_DIR as it was', LONG, () => withStepperLock(async () => {
  const stepperDir = stepperGitSandbox();
  const before = gitStatus(stepperDir);
  const env = { ...ENV, STEPPER_DIR: stepperDir };
  const i = await run(process.execPath, [STEPPER_MJS, 'install', 'stepper-ext'], { env });
  assert.equal(i.status, 0, `install should succeed:\n${out(i)}`);
  assert.ok(existsSync(join(stepperDir, 'stepper', 'sites', 'http', 'register.py')), 'install should copy the http domain');
  const r = await run(process.execPath, [STEPPER_MJS, 'remove'], { env });
  assert.equal(r.status, 0, `remove should succeed:\n${out(r)}`);
  assert.equal(gitStatus(stepperDir), before, 'remove should delete exactly what install wrote');
}));

// | Install interrupted (error, Ctrl-C) | Everything installed so far is removed | 03, 06 |
test('a run interrupted with Ctrl-C after installing removes everything it installed', LONG, () => withStepperLock(async () => {
  assert.ok(existsSync(STEPPER_MJS), 'trial/stepper.mjs should exist');
  const { dir } = await uiApp(TODOS_SPEC, 'todo');
  const stepperDir = stepperGitSandbox();
  const before = gitStatus(stepperDir);
  const wf = join(tempDir(), 'slow.json');
  writeJson(wf, { name: 'slow', domain: 'http', steps: [{ action: 'http_request', description: 'list', extra: { method: 'GET', path: '/todos' } }] });
  const r = await runAndInterrupt(process.execPath, [STEPPER_MJS, 'run', dir, wf], { env: { ...ENV, STEPPER_DIR: stepperDir } },
    () => existsSync(join(stepperDir, 'stepper', 'sites', 'http')));
  assert.ok(r.status !== null || r.signal, out(r));
  assert.equal(gitStatus(stepperDir), before, `after Ctrl-C everything installed should be removed:\n${out(r).slice(-2000)}`);
}));

test('a run that fails after installing (the app does not start) removes everything it installed', LONG, () => withStepperLock(async () => {
  assert.ok(existsSync(STEPPER_MJS), 'trial/stepper.mjs should exist');
  const { dir } = await uiApp(TODOS_SPEC, 'todo');
  const broken = join(tempDir(), 'broken-app');
  mkdirSync(broken, { recursive: true });
  cpSync(join(dir, 'stepper-site'), join(broken, 'stepper-site'), { recursive: true });
  writeFileSync(join(broken, 'package.json'), JSON.stringify({ name: 'broken', private: true, scripts: { start: 'node -e "process.exit(1)"' } }));
  const stepperDir = stepperGitSandbox();
  const before = gitStatus(stepperDir);
  const wf = join(tempDir(), 'never.json');
  writeJson(wf, { name: 'never', domain: 'http', steps: [{ action: 'http_request', description: 'list', extra: { method: 'GET', path: '/todos' } }] });
  const r = await run(process.execPath, [STEPPER_MJS, 'run', broken, wf], { env: { ...ENV, STEPPER_DIR: stepperDir } });
  assert.notEqual(r.status, 0, `a run whose app does not start should fail:\n${out(r).slice(-2000)}`);
  assert.equal(gitStatus(stepperDir), before, 'everything installed should be removed after the error');
}));

// | Glue action whose control is missing or whose submit does not land | Step `failed`, naming the action and the method | 04 |
test('a glue action whose control is missing fails the step, naming the action', LONG, async () => {
  const { res } = await shopWorkflow(
    async (app) => ({ team: await makeTeam(app) }),
    (c) => [{ action: 'shop_edit', description: 'no such control', extra: { resource: 'teams', id: c.team.id, values: { Colour: 'red' } } }],
  );
  const step = stepAt(res, 0);
  assert.equal(step.status, 'failed', stepsText(res));
  assert.match(step.error ?? '', /shop_edit/, stepsText(res));
});

test('a glue action whose submit does not land fails the step, naming the action', LONG, async () => {
  const { res, checked } = await shopWorkflow(
    async () => ({}),
    () => [{ action: 'shop_create', description: 'age out of range', extra: { resource: 'players', values: { Name: 'Kid', Email: 'kid@example.com', Age: 5, Height: 1.2 } } }],
    async (app) => (await app.call('GET', '/players')).body.length,
  );
  const step = stepAt(res, 0);
  assert.equal(step.status, 'failed', stepsText(res));
  assert.match(step.error ?? '', /shop_create/, stepsText(res));
  assert.equal(checked, 0);
});

// | `<app>_delete` when the page shows an error | Step `failed` unless `expect_error` was given | 04 |
test('<app>_delete when the page shows an error fails, and passes with expect_error leaving the row', LONG, async () => {
  const prepare = async (app) => { const t = await makeTeam(app); await makePlayer(app, t.id); return { id: t.id }; };
  const without = await shopWorkflow(prepare, (c) => [{ action: 'shop_delete', description: 'refused', extra: { resource: 'teams', id: c.id } }]);
  assert.equal(stepAt(without.res, 0).status, 'failed', stepsText(without.res));
  const withExpect = await shopWorkflow(prepare,
    (c) => [{ action: 'shop_delete', description: 'refused, expected', extra: { resource: 'teams', id: c.id, expect_error: true } }],
    async (app, c) => (await app.call('GET', `/teams/${c.id}`)).status);
  assertAllActed(withExpect.res, 'shop_delete with expect_error');
  assert.equal(withExpect.checked, 200, 'the row should still be there');
});

// | A workflow step skipped by `when` | Counted as not acted: the run fails | 03, 06 |
test('a workflow step skipped by when makes the run fail', LONG, () => withStepperLock(async () => {
  const { dir } = await uiApp(TODOS_SPEC, 'todo');
  const wf = join(tempDir(), 'skips.json');
  writeJson(wf, {
    name: 'skips', domain: 'http', steps: [
      { action: 'http_request', description: 'list', extra: { method: 'GET', path: '/todos' } },
      { action: 'http_assert_status', description: 'never runs', when: { context_greater_than: { key: 'absent_counter', value: 1 } }, extra: { expected: 200 } },
    ],
  });
  const r = await run(process.execPath, [STEPPER_MJS, 'run', '--sandbox', dir, wf]);
  assert.equal(r.status, 1, `a skipped step should fail the run:\n${out(r).slice(-2000)}`);
  assert.equal(lastLine(r.stdout), '0 passed, 1 failed');
}));
