// Story 2: Manage records in the generated UI
// Needs network (the CLI runs `npm install`) and a browser: the checks drive the generated UI with playwright
// from /home/claude/.stepper-venv and the Chromium at /opt/pw-browsers/chromium.
// The app is generated once from fixtures/shop.spec.json with `--ui shop`; every test starts it fresh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LONG, browse, freshApp, makePlayer, makeTeam, uniq } from './helpers.mjs';

/** Starts a fresh app, runs fn(app), stops the app. */
async function withApp(fn) {
  const app = await freshApp();
  try { return await fn(app); } finally { app.stop(); }
}

// - [ ] Every resource has a list page at `/ui/<path>` with a table (`<p>-table`, a `Table`) and a button
//       named `New` (`<p>-new`). While the list request is pending the page shows `<p>-loading` (a block with
//       `aria-busy="true"` holding `Skeleton`s) and no table; with no rows it shows `<p>-empty` (a block holding an
//       `EmptyState` whose heading is `No records yet` and whose action is the `New` button) instead of the table; when the
//       request fails it shows `<p>-alert` with the server's message. A boolean cell holds a `Badge`
//       `<p>-badge-<f>` whose text is `Yes` or `No`; a ref column shows the parent's display value (its first
//       required string field, else its id).
test('every resource with a list has a list page with a table of its rows and a New button', LONG, () => withApp(async (app) => {
  const team = await makeTeam(app);
  await makePlayer(app, team.id);
  await app.call('POST', '/memos', { text: 'remember' });
  await browse(app.base, `
    for p in ['teams', 'players', 'memos']:
        go('/ui/' + p)
        expect(tid(p + '-table')).to_be_visible()
        expect(tid(p + '-table').locator('[data-testid^="' + p + '-row-"]')).to_have_count(1)
        expect(tid(p + '-new')).to_be_visible()
        expect(tid(p + '-new')).to_have_text(re.compile(r'^\\s*New\\b'))
    go('/ui/teams')
    expect(tid('teams-row-${team.id}')).to_be_visible()
  `);
}));

test('while the list request is pending the page shows <p>-loading (aria-busy="true") and no table', LONG, () => withApp(async (app) => {
  await makeTeam(app);
  await browse(app.base, `
    held = []
    page.route(lambda url: '/teams' in url and '/ui/' not in url, lambda route: held.append(route))
    go('/ui/teams')
    for _ in range(100):
        if held:
            break
        page.wait_for_timeout(100)
    if not held:
        fail('the list page should request the teams from the API')
    expect(tid('teams-loading')).to_have_count(1)
    expect(tid('teams-loading')).to_have_attribute('aria-busy', 'true')
    expect(tid('teams-table')).to_have_count(0)
    for r in held:
        r.continue_()
    page.unroute_all()
    expect(tid('teams-table')).to_be_visible()
    expect(tid('teams-loading')).to_have_count(0)
  `);
}));

test('with no rows the list shows <p>-empty with the heading "No records yet" and the New button, and no table', LONG, () => withApp(async (app) => {
  await browse(app.base, `
    go('/ui/teams')
    empty = tid('teams-empty')
    expect(empty).to_be_visible()
    expect(empty.get_by_role('heading', name='No records yet')).to_be_visible()
    expect(empty.get_by_test_id('teams-new')).to_be_visible()
    expect(tid('teams-table')).to_have_count(0)
  `);
}));

test('when the list request fails the page shows <p>-alert with the server\'s message', LONG, () => withApp(async (app) => {
  await browse(app.base, `
    def boom(route):
        if route.request.resource_type in ('fetch', 'xhr'):
            route.fulfill(status=500, content_type='application/json', body=json.dumps({'error': 'the shelves are on fire'}))
        else:
            route.continue_()
    page.route(lambda url: '/teams' in url and '/ui/' not in url, boom)
    go('/ui/teams')
    expect(tid('teams-alert')).to_be_visible()
    expect(tid('teams-alert')).to_contain_text('the shelves are on fire')
  `);
}));

test('a boolean cell holds a Badge <p>-badge-<f> whose text is Yes or No', LONG, () => withApp(async (app) => {
  const on = await makeTeam(app, { active: true });
  const off = await makeTeam(app, { active: false });
  await browse(app.base, `
    go('/ui/teams')
    expect(tid('teams-row-${on.id}').get_by_test_id('teams-badge-active')).to_have_text('Yes')
    expect(tid('teams-row-${off.id}').get_by_test_id('teams-badge-active')).to_have_text('No')
  `);
}));

test('a ref column shows the parent\'s display value (its first required string field)', LONG, () => withApp(async (app) => {
  const team = await makeTeam(app, { name: 'Rovers United' });
  const player = await makePlayer(app, team.id);
  await browse(app.base, `
    go('/ui/players')
    row = tid('players-row-${player.id}')
    expect(row).to_contain_text('Rovers United')
    expect(row).not_to_contain_text('${team.id}')
  `);
}));

// - [ ] When the spec has `filters`, the list has a `FilterBar` with one labelled control per filter
//       (`<p>-filter-<f>`: text for strings and numbers, a select with `Any`, `Yes`, `No` for booleans) and a
//       button named `Apply`; the table then shows only matching rows. When the spec has `paginate`,
//       `<p>-pagination` (a `Pagination`, a `nav` landmark) sits under the table with buttons named `Previous`
//       and `Next` and a status text starting `Page <n>`; the table shows at most `defaultLimit` rows, `Next`
//       shows the following rows and is disabled when the API returned fewer than `defaultLimit` rows,
//       `Previous` is disabled on page 1. The current page is in the URL as `?page=<n>`, so
//       `/ui/<p>?page=2` opens page 2.
test('a boolean filter is a labelled select with Any, Yes, No; Apply shows only matching rows', LONG, () => withApp(async (app) => {
  const on = await makeTeam(app, { active: true });
  const off = await makeTeam(app, { active: false });
  await browse(app.base, `
    go('/ui/teams')
    expect(tid('teams-row-${on.id}')).to_be_visible()
    f = tid('teams-filter-active')
    expect(f).to_be_visible()
    if f.evaluate('e => e.tagName') != 'SELECT':
        fail('teams-filter-active should be a select')
    texts = [t.strip() for t in f.locator('option').all_inner_texts()]
    if texts != ['Any', 'Yes', 'No']:
        fail('the boolean filter options should be Any, Yes, No; got %r' % texts)
    expect(page.get_by_label('Active', exact=True)).to_have_attribute('data-testid', 'teams-filter-active')
    f.select_option(label='No')
    page.get_by_role('button', name='Apply').click()
    expect(tid('teams-row-${off.id}')).to_be_visible()
    expect(tid('teams-row-${on.id}')).to_have_count(0)
  `);
}));

test('a string filter is a labelled text control; Apply shows only matching rows', LONG, () => withApp(async (app) => {
  const team = await makeTeam(app);
  const a = await makePlayer(app, team.id, { name: 'Ada Lovelace' });
  const b = await makePlayer(app, team.id, { name: 'Grace Hopper' });
  await browse(app.base, `
    go('/ui/players')
    expect(tid('players-row-${a.id}')).to_be_visible()
    expect(tid('players-row-${b.id}')).to_be_visible()
    f = tid('players-filter-name')
    if f.evaluate('e => e.tagName') != 'INPUT':
        fail('players-filter-name should be a text input')
    expect(page.get_by_label('Name', exact=True)).to_have_attribute('data-testid', 'players-filter-name')
    f.fill('Grace Hopper')
    page.get_by_role('button', name='Apply').click()
    expect(tid('players-row-${b.id}')).to_be_visible()
    expect(tid('players-row-${a.id}')).to_have_count(0)
  `);
}));

test('a paginated list shows defaultLimit rows with Previous, Next and "Page <n>", and keeps the page in the URL', LONG, () => withApp(async (app) => {
  for (let i = 0; i < 3; i++) await makeTeam(app);
  await browse(app.base, `
    rows = page.locator('[data-testid^="teams-row-"]')
    go('/ui/teams')
    expect(tid('teams-table')).to_be_visible()
    expect(rows).to_have_count(2)
    nav = tid('teams-pagination')
    expect(nav).to_be_visible()
    if not nav.evaluate("e => e.tagName === 'NAV' || e.getAttribute('role') === 'navigation' || !!e.querySelector('nav')"):
        fail('teams-pagination should be a nav landmark')
    below = page.evaluate("() => { const t = document.querySelector('[data-testid=teams-table]'), n = document.querySelector('[data-testid=teams-pagination]'); return !!(t.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING); }")
    if not below:
        fail('teams-pagination should sit under the table')
    prev = nav.get_by_role('button', name='Previous')
    nxt = nav.get_by_role('button', name='Next')
    expect(nav).to_contain_text(re.compile(r'Page 1'))
    expect(prev).to_be_disabled()
    expect(nxt).to_be_enabled()
    first_ids = sorted(rows.evaluate_all('es => es.map(e => e.dataset.testid)'))
    nxt.click()
    expect(page).to_have_url(re.compile(r'[?&]page=2'))
    expect(rows).to_have_count(1)
    expect(nav).to_contain_text(re.compile(r'Page 2'))
    second_ids = rows.evaluate_all('es => es.map(e => e.dataset.testid)')
    if set(second_ids) & set(first_ids):
        fail('Next should show the following rows; page 2 repeats %r' % second_ids)
    expect(nxt).to_be_disabled()
    expect(prev).to_be_enabled()
    go('/ui/teams?page=2')
    expect(rows).to_have_count(1)
    expect(tid('teams-pagination')).to_contain_text(re.compile(r'Page 2'))
  `);
}));

// - [ ] `/ui/<path>/new` is a `Form` with one labelled control per field (`TextField`, `TextArea` for a
//       string field named `body`, `content`, `description`, `notes`, `summary` or `text`, `Checkbox` for booleans, `SelectField` listing the parent rows
//       for a ref). Submitting checks the values with the same zod schema the server uses and, without
//       sending a request, shows each problem as that field's error: the control `<p>-field-<f>` gets
//       `aria-invalid="true"`, and its `aria-describedby` names the element with id `<p>-field-<f>-error`,
//       whose text is the message (for example `title must not be blank`). A 400 or 409 from the server shows
//       as the form's error: `<p>-form-error`, inside the form's `Alert` (`role="alert"`), holds the server's message, and no
//       control is marked invalid. Success opens the new row's detail page.
test('/ui/<path>/new has one labelled control per field: text, textarea for long text, checkbox, select of parents', LONG, () => withApp(async (app) => {
  const t1 = await makeTeam(app, { name: 'Alpha Club' });
  const t2 = await makeTeam(app, { name: 'Beta Club' });
  await browse(app.base, `
    go('/ui/teams/new')
    kinds = {'name': 'INPUT', 'code': 'INPUT', 'notes': 'TEXTAREA', 'active': 'checkbox'}
    labels = {'name': 'Name', 'code': 'Code', 'notes': 'Notes', 'active': 'Active'}
    for f, kind in kinds.items():
        c = tid('teams-field-' + f)
        expect(c).to_be_visible()
        expect(page.get_by_label(labels[f], exact=True)).to_have_attribute('data-testid', 'teams-field-' + f)
        tag = c.evaluate("e => e.getAttribute('role') === 'checkbox' || e.type === 'checkbox' ? 'checkbox' : e.tagName")
        if tag != kind:
            fail('teams-field-%s should be a %s; got %s' % (f, kind, tag))
    if page.locator('form').count() < 1:
        fail('/ui/teams/new should be a form')
    go('/ui/players/new')
    for f, label in {'name': 'Name', 'email': 'Email', 'age': 'Age', 'height': 'Height', 'goals': 'Goals', 'teamId': 'Team'}.items():
        expect(page.get_by_label(label, exact=True)).to_have_attribute('data-testid', 'players-field-' + f)
    sel = tid('players-field-teamId')
    if sel.evaluate('e => e.tagName') != 'SELECT':
        fail('players-field-teamId should be a select')
    expect(sel.locator('option', has_text='Alpha Club')).to_have_count(1)
    expect(sel.locator('option', has_text='Beta Club')).to_have_count(1)
    values = sel.locator('option').evaluate_all('os => os.map(o => o.value)')
    for tid_ in ['${t1.id}', '${t2.id}']:
        if tid_ not in values:
            fail('the Team select should offer the team %s; values %r' % (tid_, values))
  `);
}));

test('submitting an invalid value shows the zod message as the field error, without sending a request', LONG, () => withApp(async (app) => {
  await browse(app.base, `
    go('/ui/teams/new')
    tid('teams-field-code').fill('C1')
    tid('teams-submit').click()
    c = tid('teams-field-name')
    expect(c).to_have_attribute('aria-invalid', 'true')
    expect(c).to_have_attribute('aria-describedby', re.compile(r'(^|\\s)teams-field-name-error(\\s|$)'))
    expect(page.locator('#teams-field-name-error')).to_have_text('name must not be blank')
    page.wait_for_timeout(500)
    sent = [r for r in api_requests if r['method'] != 'GET']
    if sent:
        fail('no request should be sent for an invalid form; sent %r' % sent)
  `);
}));

test('a 409 from the server shows as <p>-form-error inside the form\'s role="alert", and no control is invalid', LONG, () => withApp(async (app) => {
  const name = uniq('Dup');
  await makeTeam(app, { name });
  await browse(app.base, `
    status, body = api('POST', '/teams', {'name': '${name}', 'code': 'other'})
    if status != 409:
        fail('fixture: a duplicate name should be 409; got %r %r' % (status, body))
    go('/ui/teams/new')
    tid('teams-field-name').fill('${name}')
    tid('teams-field-code').fill('C2')
    tid('teams-submit').click()
    err = tid('teams-form-error')
    expect(err).to_contain_text(body['error'])
    if not err.evaluate("e => !!e.closest('[role=alert]')"):
        fail('teams-form-error should sit inside role="alert"')
    expect(page.locator('[aria-invalid="true"]')).to_have_count(0)
  `);
}));

test('a 400 from the server shows as <p>-form-error with the server\'s message', LONG, () => withApp(async (app) => {
  const team = await makeTeam(app);
  await browse(app.base, `
    def bad(route):
        if route.request.resource_type in ('fetch', 'xhr') and route.request.method == 'POST':
            route.fulfill(status=400, content_type='application/json', body=json.dumps({'error': 'the referee says no'}))
        else:
            route.continue_()
    page.route(lambda url: url.rstrip('/').endswith('/players'), bad)
    go('/ui/players/new')
    tid('players-field-name').fill('Ada')
    tid('players-field-email').fill('ada@example.com')
    tid('players-field-age').fill('30')
    tid('players-field-height').fill('1.7')
    tid('players-field-teamId').select_option(value='${team.id}')
    tid('players-submit').click()
    expect(tid('players-form-error')).to_contain_text('the referee says no')
    expect(page.locator('[aria-invalid="true"]')).to_have_count(0)
  `);
}));

test('a successful submit opens the new row\'s detail page', LONG, () => withApp(async (app) => {
  const data = await browse(app.base, `
    name = 'Gamma Club'
    go('/ui/teams/new')
    tid('teams-field-name').fill(name)
    tid('teams-field-code').fill('G1')
    tid('teams-field-notes').fill('long\\ntext')
    tid('teams-submit').click()
    page.wait_for_url(re.compile(r'/ui/teams/(?!new)[^/?#]+$'))
    data['id'] = page.url.rstrip('/').split('/')[-1]
    expect(tid('teams-detail')).to_contain_text(data['id'])
    expect(tid('teams-detail')).to_contain_text(name)
  `);
  const r = await app.call('GET', `/teams/${data.id}`);
  assert.equal(r.status, 200, `the new team should exist; got ${r.status}`);
  assert.equal(r.body.name, 'Gamma Club');
  assert.equal(r.body.notes, 'long\ntext');
}));

// - [ ] `/ui/<path>/<id>` shows the row in a `DescriptionList` (including its id); for a ref declared with
//       `nestedList` the parent's detail page also lists its children in a table; for each counter there is a
//       labelled number input and a button named after the counter's action that applies it and shows the
//       updated row, or the server's error.
test('/ui/<path>/<id> shows the row, including its id, in a DescriptionList', LONG, () => withApp(async (app) => {
  const team = await makeTeam(app, { name: 'Delta Club', code: 'D-77' });
  await browse(app.base, `
    go('/ui/teams/${team.id}')
    d = tid('teams-detail')
    expect(d).to_contain_text('${team.id}')
    expect(d).to_contain_text('Delta Club')
    expect(d).to_contain_text('D-77')
    if not d.evaluate("e => e.tagName === 'DL' || !!e.querySelector('dl')"):
        fail('teams-detail should be a description list')
  `);
}));

test('the parent\'s detail page lists its children (nestedList) in a table', LONG, () => withApp(async (app) => {
  const team = await makeTeam(app);
  const other = await makeTeam(app);
  await makePlayer(app, team.id, { name: 'Child One' });
  await makePlayer(app, other.id, { name: 'Somebody Else' });
  await browse(app.base, `
    go('/ui/teams/${team.id}')
    expect(page.locator('table', has_text='Child One')).to_have_count(1)
    expect(page.get_by_text('Somebody Else')).to_have_count(0)
  `);
}));

test('a counter has a labelled number input and a button named after its action that applies it, or shows the server\'s error', LONG, () => withApp(async (app) => {
  const team = await makeTeam(app);
  const player = await makePlayer(app, team.id);
  await browse(app.base, `
    go('/ui/players/${player.id}')
    inp = tid('players-counter-score-input')
    btn = tid('players-counter-score-button')
    expect(inp).to_be_visible()
    if inp.evaluate('e => e.type') != 'number':
        fail('the counter input should be a number input')
    if inp.evaluate('e => e.labels ? Array.from(e.labels).filter(l => l.innerText.trim()).length : 0') < 1 and not inp.get_attribute('aria-label'):
        fail('the counter input should be labelled')
    expect(btn).to_have_text(re.compile('score', re.I))
    inp.fill('3')
    btn.click()
    expect(tid('players-detail')).to_contain_text(re.compile(r'Goals\\s*3'))
    status, row = api('GET', '/players/${player.id}')
    if row['goals'] != 3:
        fail('the counter should add 3 goals; got %r' % row)
    st, refusal = api('POST', '/players/${player.id}/score', {'by': -10})
    if st != 409:
        fail('fixture: going below the floor should be 409; got %r %r' % (st, refusal))
    inp.fill('-10')
    btn.click()
    expect(page.get_by_role('alert')).to_contain_text(refusal['error'])
    status, row = api('GET', '/players/${player.id}')
    if row['goals'] != 3:
        fail('a refused counter should leave goals at 3; got %r' % row)
  `);
}));

// - [ ] `/ui/<path>/<id>/edit` exists only when the spec has `replace` (sends `PUT` with every field) or
//       `update` (sends `PATCH`); immutable fields are shown read-only there.
test('edit with update sends PATCH and shows immutable fields read-only', LONG, () => withApp(async (app) => {
  const team = await makeTeam(app, { code: 'IMM-1' });
  await browse(app.base, `
    go('/ui/teams/${team.id}')
    tid('teams-edit').click()
    expect(page).to_have_url(re.compile(r'/ui/teams/${team.id}/edit$'))
    code = tid('teams-field-code')
    if code.count():
        if not code.evaluate("e => e.readOnly || e.disabled || !['INPUT','TEXTAREA','SELECT'].includes(e.tagName)"):
            fail('the immutable code should be read-only on the edit page')
    else:
        expect(page.locator('body')).to_contain_text('IMM-1')
    tid('teams-field-name').fill('Renamed Club')
    tid('teams-submit').click()
    expect(page).to_have_url(re.compile(r'/ui/teams/${team.id}$'))
    expect(tid('teams-detail')).to_contain_text('Renamed Club')
    writes = [r for r in api_requests if r['method'] in ('PUT', 'PATCH', 'POST')]
    if [r['method'] for r in writes] != ['PATCH'] or not writes[0]['url'].endswith('/teams/${team.id}'):
        fail('saving the edit should send one PATCH /teams/<id>; sent %r' % writes)
  `);
  assert.equal((await app.call('GET', `/teams/${team.id}`)).body.name, 'Renamed Club');
}));

test('edit with replace sends PUT with every field', LONG, () => withApp(async (app) => {
  const team = await makeTeam(app);
  const player = await makePlayer(app, team.id, { name: 'Old Name' });
  await browse(app.base, `
    go('/ui/players/${player.id}/edit')
    tid('players-field-name').fill('New Name')
    tid('players-submit').click()
    expect(page).to_have_url(re.compile(r'/ui/players/${player.id}$'))
    writes = [r for r in api_requests if r['method'] in ('PUT', 'PATCH', 'POST')]
    if [r['method'] for r in writes] != ['PUT']:
        fail('saving the edit should send one PUT; sent %r' % writes)
    else:
        body = json.loads(writes[0]['body'])
        for f in ['name', 'email', 'age', 'height', 'goals', 'teamId']:
            if f not in body:
                fail('the PUT should send every field; %s is missing from %r' % (f, body))
        if body.get('name') != 'New Name':
            fail('the PUT should send the new name; got %r' % body)
  `);
  assert.equal((await app.call('GET', `/players/${player.id}`)).body.name, 'New Name');
}));

test('a resource without replace or update has no edit page link', LONG, () => withApp(async (app) => {
  const r = await app.call('POST', '/secrets', { label: 'shh' });
  assert.equal(r.status, 201);
  await browse(app.base, `
    go('/ui/secrets/${r.body.id}')
    expect(tid('secrets-detail')).to_contain_text('shh')
    expect(tid('secrets-edit')).to_have_count(0)
    expect(page.locator('a[href$="/ui/secrets/${r.body.id}/edit"]')).to_have_count(0)
  `);
}));

// - [ ] Delete (only with the `delete` operation) asks in a `ConfirmDialog`; confirming deletes and returns
//       to the list; a refusal (for example 409) shows as an `Alert` and the row stays.
test('delete asks in a ConfirmDialog; confirming deletes and returns to the list', LONG, () => withApp(async (app) => {
  const team = await makeTeam(app);
  await browse(app.base, `
    go('/ui/teams/${team.id}')
    tid('teams-delete').click()
    expect(page.locator('[role=dialog], [role=alertdialog], dialog[open]')).to_be_visible()
    status, _ = api('GET', '/teams/${team.id}')
    if status != 200:
        fail('asking should not delete yet; GET answered %r' % status)
    tid('teams-confirm-delete').click()
    expect(page).to_have_url(re.compile(r'/ui/teams/?(\\?.*)?$'))
    expect(tid('teams-row-${team.id}')).to_have_count(0)
  `);
  assert.equal((await app.call('GET', `/teams/${team.id}`)).status, 404, 'the team should be deleted');
}));

test('a refused delete (409) shows as an Alert and the row stays', LONG, () => withApp(async (app) => {
  const team = await makeTeam(app);
  await makePlayer(app, team.id);
  await browse(app.base, `
    go('/ui/teams/${team.id}')
    tid('teams-delete').click()
    tid('teams-confirm-delete').click()
    expect(page.get_by_role('alert')).to_be_visible()
    status, refusal = api('DELETE', '/teams/${team.id}')
    if status != 409:
        fail('fixture: deleting a team with players should be 409; got %r' % status)
    else:
        expect(page.get_by_role('alert')).to_contain_text(refusal['error'])
  `);
  assert.equal((await app.call('GET', `/teams/${team.id}`)).status, 200, 'the team should still be there');
}));

// - [ ] Every control has a visible label and a `data-testid`.
test('every control has a visible label and a data-testid', LONG, () => withApp(async (app) => {
  const team = await makeTeam(app);
  const player = await makePlayer(app, team.id);
  await browse(app.base, `
    check = """() => Array.from(document.querySelectorAll('input, select, textarea'))
      .filter(e => e.type !== 'hidden' && !e.closest('[data-testid=theme]'))
      .filter(e => !e.getAttribute('data-testid') || !(e.labels && Array.from(e.labels).some(l => l.innerText.trim() && l.getClientRects().length)))
      .map(e => e.outerHTML.slice(0, 160))"""
    pages = ['/ui/teams', '/ui/teams/new', '/ui/teams/${team.id}/edit', '/ui/players', '/ui/players/new',
             '/ui/players/${player.id}', '/ui/players/${player.id}/edit', '/ui/memos/new', '/ui/secrets/new']
    for path in pages:
        go(path)
        page.wait_for_load_state('networkidle')
        if page.locator('input, select, textarea').count() == 0:
            fail('%s should show its controls' % path)
        bad = page.evaluate(check)
        if bad:
            fail('%s: controls without a visible label or a data-testid: %r' % (path, bad))
    for path in ['/ui/teams/new', '/ui/players/new']:
        go(path)
        p = path.split('/')[2]
        expect(tid(p + '-submit')).to_be_visible()
  `);
}));

// - [ ] Every page has a theme control: a select inside the element `theme`, labelled `Theme` (visible label
//       and accessible name), with the options `System`, `Light` and `Dark`. Choosing `Dark` sets
//       `data-theme="dark"` on the `<html>` element; choosing `Light` sets
//       `data-theme="light"`. After a reload the `<html>` element still has the chosen `data-theme` before any
//       click, and the control shows the chosen option. With nothing chosen yet, `<html>` has
//       `data-theme="system"`.
test('every page has a theme select labelled Theme with System, Light and Dark', LONG, () => withApp(async (app) => {
  const team = await makeTeam(app);
  await browse(app.base, `
    for path in ['/ui/teams', '/ui/teams/new', '/ui/teams/${team.id}', '/ui/teams/${team.id}/edit', '/ui/players', '/ui/memos']:
        go(path)
        control = tid('theme').get_by_role('combobox', name='Theme')
        expect(control).to_have_count(1)
        expect(control).to_be_visible()
        expect(tid('theme').get_by_text('Theme', exact=True)).to_be_visible()
        control.click()
        opts = page.get_by_role('listbox', name='Theme').get_by_role('option')
        expect(opts).to_have_count(3)
        for i, name in enumerate(['System', 'Light', 'Dark']):
            expect(opts.nth(i)).to_have_accessible_name(name)
        page.keyboard.press('Escape')
  `);
}));

test('with nothing chosen <html> has data-theme="system"; Dark and Light set it and it survives a reload', LONG, () => withApp(async (app) => {
  await browse(app.base, `
    html = page.locator('html')
    go('/ui/teams')
    expect(tid('theme').locator('select')).to_be_visible()
    expect(html).to_have_attribute('data-theme', 'system')
    tid('theme').locator('select').select_option(label='Dark')
    expect(html).to_have_attribute('data-theme', 'dark')
    page.reload()
    expect(html).to_have_attribute('data-theme', 'dark')
    sel = tid('theme').locator('select')
    expect(sel.locator('option:checked')).to_have_text('Dark')
    sel.select_option(label='Light')
    expect(html).to_have_attribute('data-theme', 'light')
    page.reload()
    expect(html).to_have_attribute('data-theme', 'light')
    expect(tid('theme').locator('select').locator('option:checked')).to_have_text('Light')
  `);
}));
