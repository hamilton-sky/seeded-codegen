// Edge cases (spec.md § Edge cases): one or more tests per row of the table.
// Most rows run against the kitchen spec (helpers.mjs) generated with --backend python. Where the row says "as the
// TypeScript app / as Express does", the same request also goes to the kitchen spec's TypeScript app.
// Needs the network (pip install, npm install) and Python 3.13 (and python3.12 for the older-interpreter row).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import {
  ENV, LONG, REPO, USAGE, assertError, fixtureText, generate, generatedOnce, isPythonApp, isTsApp, kitchenPy,
  kitchenSpec, makePlayer, makeTeam, nonEmptyLines, notesSpec, out, playerBody, renderPy, renderTs, runCli,
  sharedApp, shelfSpec, specFile, startApp, tail, tempDir, uniq,
} from './helpers.mjs';

const app = () => sharedApp('kitchen', kitchenPy);
const tsApp = () => sharedApp('kitchen-ts', () => generatedOnce('kitchen-ts', () => generate(kitchenSpec(), { backend: 'typescript' })));
const shelfApp = () => sharedApp('shelf', () => generatedOnce('shelf', () => generate(shelfSpec(), { files: { 'server/book_custom.py': fixtureText('book_custom.py') } })));
const uiApp = () => generatedOnce('ui-py', () => generate(kitchenSpec(), { ui: 'kitchen' }));

// | `--backend ruby`, or `--backend` twice | exit 1, usage line | 01 |
test('--backend ruby, or --backend twice: exit 1 and the usage line', LONG, async () => {
  const spec = specFile(kitchenSpec());
  for (const extra of [['--backend', 'ruby'], ['--backend', 'python', '--backend', 'typescript']]) {
    const dir = join(tempDir(), 'app');
    const r = await runCli([spec, dir, ...extra]);
    assert.equal(r.status, 1, `${extra.join(' ')}: ${tail(out(r))}`);
    assert.ok(nonEmptyLines(r.stderr + r.stdout).includes(USAGE), `${extra.join(' ')} should print:\n${USAGE}\ngot:\n${out(r)}`);
    assert.ok(!existsSync(dir), 'nothing should be written');
  }
});

// | Python 3.13 not found (or `CODEGEN_PYTHON` names something older) | `GATE FAILED (python venv):` saying which
//   interpreter and that 3.13 is needed, exit 3 | 01 |
test('Python 3.13 not found, or CODEGEN_PYTHON older: GATE FAILED (python venv): naming the interpreter and 3.13, exit 3', LONG, async () => {
  const older = spawnSync('python3.12', ['--version']);
  assert.equal(older.status, 0, 'fixture sanity: python3.12 is installed on this host');
  for (const interpreter of ['/nonexistent/acceptance/python3.13', 'python3.12']) {
    const g = await generate(notesSpec({ hooks: null, actions: null }), { env: { ...ENV, CODEGEN_PYTHON: interpreter }, expect: null });
    assert.equal(g.status, 3, `CODEGEN_PYTHON=${interpreter}: exit 3; got ${g.status}\n${tail(out(g))}`);
    const at = g.stderr.indexOf('GATE FAILED (python venv):');
    assert.ok(at >= 0, `CODEGEN_PYTHON=${interpreter}: stderr should hold GATE FAILED (python venv):; got:\n${tail(g.stderr)}`);
    const msg = g.stderr.slice(at);
    assert.ok(msg.includes(interpreter), `the failure should say which interpreter (${interpreter}); got:\n${tail(msg)}`);
    assert.ok(msg.includes('3.13'), `the failure should say that 3.13 is needed; got:\n${tail(msg)}`);
  }
});

// | A body with `NaN`, `Infinity` or `-Infinity` | 400 `the body is not valid JSON` | 01 |
test('a body with NaN, Infinity or -Infinity is 400 "the body is not valid JSON"', LONG, async () => {
  const a = await app();
  for (const text of ['{"name": "x", "code": "c", "founded": NaN}', '{"name": "x", "code": "c", "founded": Infinity}', '{"name": "x", "code": "c", "founded": -Infinity}', '[NaN]']) {
    assertError(await a.send('POST', '/teams', text), 400, 'the body is not valid JSON', text);
  }
});

// | JSON nested deeper than the parser can take | 400 with a JSON error, never 500 | 01 |
test('JSON nested deeper than the parser can take is 400 with a JSON error', LONG, async () => {
  const a = await app();
  for (const depth of [5000, 50000]) {
    const text = `{"name": ${'['.repeat(depth)}${']'.repeat(depth)}, "code": "c"}`;
    assert.ok(Buffer.byteLength(text) <= 102400);
    assertError(await a.send('POST', '/teams', text), 400, undefined, `nesting ${depth} deep`);
  }
});

// | A body over 102400 bytes (express.json's default limit) | 413 `the body is too large` | 01 |
test('a body over 102400 bytes is 413 "the body is too large"; 102400 bytes is read', LONG, async () => {
  const a = await app();
  const body = (size) => {
    const shell = '{"text": ""}';
    const t = `{"text": "${'x'.repeat(size - shell.length)}"}`;
    assert.equal(Buffer.byteLength(t), size);
    return t;
  };
  for (const size of [102401, 200000, 2_000_000]) assertError(await a.send('POST', '/notes', body(size)), 413, 'the body is too large', `${size} bytes`);
  const exact = await a.send('POST', '/notes', body(102400));
  assert.equal(exact.status, 201, `a body of exactly 102400 bytes should be read; got ${exact.status} ${exact.text.slice(0, 200)}`);
});

// | A body with a `content-encoding` the app cannot decode | a 4xx JSON error, never 500 | 01 |
test('a body with a content-encoding the app cannot decode is a 4xx JSON error', LONG, async () => {
  const a = await app();
  for (const [encoding, body] of [['gzip', 'this is not gzip'], ['deflate', 'nor deflate'], ['x-acceptance-unknown', '{"name": "x", "code": "c"}'], ['br', 'not brotli']]) {
    const r = await a.raw('POST', '/teams', { headers: { 'content-type': 'application/json', 'content-encoding': encoding }, body });
    assert.ok(r.status >= 400 && r.status < 500, `content-encoding ${encoding}: a 4xx; got ${r.status} ${r.text}`);
    assertError(r, r.status, undefined, `content-encoding ${encoding}`);
  }
});

// | No body, or a body without a JSON content type | read as `{}` (then the required-field 400s), as Express does | 01 |
test('no body, or a body without a JSON content type, is read as {}', LONG, async () => {
  const a = await app();
  const ts = await tsApp();
  const requests = [
    ['POST', '/teams', {}],
    ['POST', '/teams', { headers: { 'content-type': 'text/plain' }, body: '{"name": "x", "code": "c"}' }],
    ['POST', '/teams', { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'name=x&code=c' }],
    ['POST', '/teams', { headers: {}, body: '{"name": "x", "code": "c"}' }],
  ];
  for (const [method, path, opts] of requests) {
    const r = await a.raw(method, path, opts);
    assertError(r, 400, 'name is required', `${method} ${path} ${JSON.stringify(opts)}`);
    const t = await ts.raw(method, path, opts);
    assert.deepEqual([r.status, r.body], [t.status, t.body], `as Express does: ${JSON.stringify(opts)}`);
  }
});

// | `true` for a number or integer field (Python's `bool` is an `int`) | 400 `<f> must be a number` | 01 |
test('true for a number or integer field is 400 "<f> must be a number"', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  assertError(await a.call('POST', '/players', playerBody(team.id, { rating: true })), 400, 'rating must be a number');
  assertError(await a.call('POST', '/players', playerBody(team.id, { age: true })), 400, 'age must be a number');
  assertError(await a.call('POST', '/players', playerBody(team.id, { goals: false })), 400, 'goals must be a number');
  assertError(await a.call('PATCH', `/teams/${team.id}`, { founded: true }), 400, 'founded must be a number');
});

// | `1.0` or `1e2` for an integer field | accepted as 1 and 100 | 01 |
test('1.0 or 1e2 for an integer field is accepted as 1 and 100', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  for (const [literal, value] of [['1.0', 1], ['1e2', 100], ['1E2', 100], ['2.50e1', 25]]) {
    const text = JSON.stringify(playerBody(team.id)).replace(/}$/, `,"goals":${literal}}`);
    const r = await a.send('POST', '/players', text);
    assert.equal(r.status, 201, `goals ${literal}: ${r.text}`);
    assert.equal(r.body.goals, value);
    assert.match(r.text, new RegExp(`"goals":\\s*${value}(?![.\\deE])`), `goals should be written back as the integer ${value}; got ${r.text}`);
    assert.equal((await a.call('GET', `/players/${r.body.id}`)).body.goals, value);
  }
  const teamText = `{"name": "${uniq()}", "code": "c", "founded": 1.9e3}`;
  const t = await a.send('POST', '/teams', teamText);
  assert.equal(t.status, 201, t.text);
  assert.equal(t.body.founded, 1900);
});

// | An integer literal too large for a float or for SQLite, for a field or a counter input | the field's 400
//   (`must be a number` / `must be at most`), or the counter's 409; never 500 | 01 |
test('an integer literal too large for a float or for SQLite is the field\'s 400 or the counter\'s 409, as the TypeScript app; never 500', LONG, async () => {
  const a = await app();
  const ts = await tsApp();
  const huge = '1' + '0'.repeat(400);
  const big = '123456789012345678901234567890';
  const answers = async (x) => {
    const team = await makeTeam(x);
    const player = await makePlayer(x, team.id);
    const results = [];
    for (const lit of [big, huge, `-${big}`, `-${huge}`, '9223372036854775808']) {
      const goals = JSON.stringify(playerBody(team.id)).replace(/}$/, `,"goals":${lit}}`);
      const age = JSON.stringify(playerBody(team.id)).replace(/"age":30/, `"age":${lit}`);
      results.push(['goals', lit.slice(0, 12), await x.send('POST', '/players', goals)]);
      results.push(['age', lit.slice(0, 12), await x.send('POST', '/players', age)]);
      results.push(['founded', lit.slice(0, 12), await x.send('PATCH', `/teams/${team.id}`, `{"founded": ${lit}}`)]);
      results.push(['score', lit.slice(0, 12), await x.send('POST', `/players/${player.id}/score`, `{"by": ${lit}}`)]);
    }
    results.push(['unchanged', '', await x.call('GET', `/players/${player.id}`)]);
    return results.map(([what, lit, r]) => [what, lit, r.status, what === 'unchanged' ? r.body.goals : r.body]);
  };
  const py = await answers(a);
  for (const [what, lit, status, body] of py) {
    if (what === 'unchanged') { assert.equal(body, 0, 'a refused counter leaves the row unchanged'); continue; }
    assert.notEqual(status, 500, `${what} ${lit}...: never 500`);
    if (what === 'score') assert.ok(status === 409 || status === 400, `${what} ${lit}...: the counter's 409 (or its 400); got ${status} ${JSON.stringify(body)}`);
    else assert.equal(status, 400, `${what} ${lit}...: the field's 400; got ${status} ${JSON.stringify(body)}`);
  }
  assert.deepEqual(py, await answers(ts), 'each answer should be the TypeScript app\'s');
});

// | `null` for an optional field | 400 `<f> must be a <type>`, as zod (`.optional()` does not take `null`) | 01 |
test('null for an optional field is 400 "<f> must be a <type>"', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  assertError(await a.call('POST', '/players', playerBody(team.id, { nickname: null })), 400, 'nickname must be a string');
  assertError(await a.call('POST', '/players', playerBody(team.id, { born: null })), 400, 'born must be a string');
  assertError(await a.call('POST', '/players', playerBody(team.id, { position: null })), 400, 'position must be a string');
  assertError(await a.call('POST', '/teams', { name: uniq(), code: 'c', founded: null }), 400, 'founded must be a number');
  assertError(await a.call('PATCH', `/teams/${team.id}`, { founded: null }), 400, 'founded must be a number');
  assertError(await a.call('PATCH', `/teams/${team.id}`, { name: null }), 400, 'name must be a string');
});

// | A string with a lone surrogate (`"\ud800"`), which SQLite cannot encode | 400 with a JSON error, never 500 | 01 |
test('a string with a lone surrogate is 400 with a JSON error', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  for (const [method, path, text] of [
    ['POST', '/teams', '{"name": "\\ud800", "code": "c"}'],
    ['POST', '/notes', '{"text": "a\\udfffb"}'],
    ['PATCH', `/teams/${team.id}`, '{"name": "\\ud83d"}'],
    ['POST', '/tags', '{"label": "\\ud800\\ud800"}'],
  ]) assertError(await a.send(method, path, text), 400, undefined, text);
  assert.equal((await a.call('GET', `/teams/${team.id}`)).body.name, team.name);
});

// | `"2031-01-01\n"` for a date, `"a@b.c\n"` for an email, non-ASCII digits in a date | refused, as the JS regexes
//   refuse them (Python's `$` and `\d` differ) | 01 |
test('"2031-01-01\\n" for a date, "a@b.c\\n" for an email and non-ASCII digits in a date are refused', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  for (const born of ['2031-01-01\n', '٢٠٣١-٠١-٠١', '2031-01-0١', '２０３１-01-01', '2031-01-01 ']) {
    assertError(await a.call('POST', '/players', playerBody(team.id, { born })), 400, 'born must be a date written YYYY-MM-DD', JSON.stringify(born));
  }
  for (const email of ['a@b.c\n', `${uniq()}@example.com\n`]) {
    assertError(await a.call('POST', '/players', playerBody(team.id, { email })), 400, 'email must be an email', JSON.stringify(email));
  }
});

// | `0000-01-01` for a date | accepted, as the TypeScript app accepts it | 01 |
test('0000-01-01 for a date is accepted', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  const p = await a.call('POST', '/players', playerBody(team.id, { born: '0000-01-01' }));
  assert.equal(p.status, 201, p.text);
  assert.equal(p.body.born, '0000-01-01');
  assert.equal((await a.call('GET', `/players/${p.body.id}`)).body.born, '0000-01-01');
});

// | `?price=7.0` on a number filter, `?done=yes` on a boolean filter | matches nothing, as `backend-runtime/list.ts` | 01 |
test('?rating=7.0 on a number filter and ?active=yes on a boolean filter match nothing', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  const p = await makePlayer(a, team.id, { rating: 7, active: true });
  const ids = async (q) => (await a.call('GET', `/players?teamId=${team.id}&${q}`)).body.map((x) => x.id);
  assert.deepEqual(await ids('rating=7'), [p.id], 'fixture sanity: the row matches 7');
  assert.deepEqual(await ids('active=true'), [p.id], 'fixture sanity: the row matches true');
  for (const q of ['rating=7.0', 'rating=7.00', 'rating=07', 'rating=%207', 'active=yes', 'active=True', 'active=1']) {
    assert.deepEqual(await ids(q), [], `?${q} should match nothing`);
  }
});

// | An id holding NUL in the URL, or one that cannot be percent-decoded | 404 for NUL, 400 `the URL is not valid`
//   for a bad escape, as Express | 01 |
test('an id holding NUL is 404; one that cannot be percent-decoded is 400 "the URL is not valid"', LONG, async () => {
  const a = await app();
  for (const [method, path] of [['GET', '/teams/%00'], ['GET', '/teams/a%00b'], ['DELETE', '/players/%00'], ['GET', '/teams/%00/players']]) {
    assertError(await a.raw(method, path), 404, path.startsWith('/players') ? 'Player not found' : 'Team not found', `${method} ${path}`);
  }
  for (const [method, path] of [['GET', '/teams/%ZZ'], ['GET', '/teams/%E0%A4%A'], ['DELETE', '/players/%'], ['GET', '/teams/%C3%28']]) {
    assertError(await a.raw(method, path), 400, 'the URL is not valid', `${method} ${path}`);
  }
});

// | A method a resource does not have (`PATCH` on a resource without `update`) | 404 `not found`, not 405 | 01 |
test('a method a resource does not have is 404 "not found", not 405', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  const coach = (await a.call('POST', '/head-coaches', { name: 'c', teamId: team.id })).body;
  const note = (await a.call('POST', '/notes', { text: 't' })).body;
  for (const [method, path, body] of [['PATCH', `/head-coaches/${coach.id}`, { name: 'x' }], ['PUT', `/notes/${note.id}`, { text: 'x' }], ['DELETE', `/notes/${note.id}`], ['DELETE', '/tags/x']]) {
    assertError(await a.call(method, path, body), 404, 'not found', `${method} ${path}`);
  }
});

// | A resource or field name that is a Python keyword or clashes with a Pydantic attribute (`Class`, `from`, `json`)
//   | the app generates and passes the gate; JSON names are unchanged | 01 |
test('a resource or field named Class, from, json or import generates, passes the gate, and keeps its JSON names', LONG, async () => {
  const spec = {
    resources: [
      { name: 'Class', path: 'classes', fields: [{ name: 'from', type: 'string' }, { name: 'json', type: 'string' }, { name: 'import', type: 'integer', optional: true }, { name: 'schema', type: 'boolean', default: false }],
        refs: [], operations: ['create', 'list', 'get', 'update', 'delete'], filters: ['from', 'schema'], counters: [] },
      { name: 'Lambda', path: 'lambdas', fields: [{ name: 'copy', type: 'string' }], refs: [{ resource: 'Class', field: 'classId', onDelete: 'cascade', nestedList: true }],
        operations: ['create', 'list', 'get'], filters: [], counters: [] },
    ],
  };
  const g = await generate(spec);
  const a = await startApp(g.dir);
  try {
    const c = await a.call('POST', '/classes', { from: 'a', json: 'b', import: 3 });
    assert.equal(c.status, 201, c.text);
    assert.deepEqual(Object.keys(c.body).sort(), ['createdAt', 'from', 'id', 'import', 'json', 'schema']);
    assert.deepEqual([c.body.from, c.body.json, c.body.import, c.body.schema], ['a', 'b', 3, false]);
    assertError(await a.call('POST', '/classes', { json: 'b' }), 400, 'from is required');
    assertError(await a.call('POST', '/classes', { from: 'a', json: 1 }), 400, 'json must be a string');
    const patched = await a.call('PATCH', `/classes/${c.body.id}`, { json: 'c', schema: true });
    assert.deepEqual([patched.status, patched.body?.json, patched.body?.schema], [200, 'c', true], patched.text);
    assert.deepEqual((await a.call('GET', '/classes?from=a&schema=true')).body.map((x) => x.id), [c.body.id]);
    const l = await a.call('POST', '/lambdas', { copy: 'x', classId: c.body.id });
    assert.equal(l.status, 201, l.text);
    assert.deepEqual(Object.keys(l.body).sort(), ['classId', 'copy', 'createdAt', 'id']);
    assert.deepEqual((await a.call('GET', `/classes/${c.body.id}/lambdas`)).body.map((x) => x.id), [l.body.id]);
    assertError(await a.call('GET', '/classes/nope'), 404, 'Class not found');
  } finally { await a.stop(); }
});

// | An action name that is a Python keyword (`"pass"`) | its Python function takes a trailing `_` (`pass_`); the
//   route is unchanged | 03 |
test('an action named "pass" is the Python function pass_; the route is POST /<path>/:id/pass', LONG, async () => {
  const a = await shelfApp();
  const b = (await a.call('POST', '/books', { title: 'kw' })).body;
  const r = await a.call('POST', `/books/${b.id}/pass`, {});
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.title, 'kw passed', 'the custom pass_ function should run');
  assertError(await a.call('POST', `/books/${b.id}/pass_`, {}), 404, 'not found', 'the route keeps the action name');
});

// | Two overlapping bookings, or two orders placed at once, sent together | one succeeds, one 409; stock taken once | 03 |
async function targetApp(t) {
  const custom = join(REPO, 'targets', t, 'custom-python');
  assert.ok(existsSync(custom), `targets/${t}/custom-python/ should exist`);
  const dir = join(tempDir(`pb-${t}-`), 'app');
  cpSync(custom, dir, { recursive: true });
  const g = await generate(join(REPO, 'targets', t, 'spec.json'), { dir });
  return startApp(g.dir);
}

test('two overlapping bookings sent together: one 201, one 409', LONG, async () => {
  const a = await targetApp('booking');
  try {
    for (let i = 0; i < 3; i++) {
      const room = (await a.call('POST', '/rooms', { name: `Room ${i}` })).body;
      const both = await Promise.all([
        a.call('POST', '/bookings', { roomId: room.id, start: '2031-11-01', end: '2031-11-05' }),
        a.call('POST', '/bookings', { roomId: room.id, start: '2031-11-03', end: '2031-11-07' }),
      ]);
      assert.deepEqual(both.map((x) => x.status).sort(), [201, 409], both.map((x) => `${x.status} ${x.text}`).join(' | '));
      assert.equal((await a.call('GET', `/rooms/${room.id}/bookings`)).body.length, 1);
    }
  } finally { await a.stop(); }
});

test('two orders placed at once for stock that covers one: one succeeds, one 409, stock taken once', LONG, async () => {
  const a = await targetApp('orders');
  try {
    const product = (await a.call('POST', '/products', { name: 'Bolt', price: 100, stock: 3 })).body;
    const orders = [];
    for (const customer of ['A', 'B']) {
      const o = (await a.call('POST', '/orders', { customer })).body;
      assert.equal((await a.call('POST', '/order-lines', { orderId: o.id, productId: product.id, quantity: 2 })).status, 201);
      orders.push(o);
    }
    const both = await Promise.all(orders.map((o) => a.call('POST', `/orders/${o.id}/place`)));
    assert.deepEqual(both.map((x) => x.status).sort(), [200, 409], both.map((x) => `${x.status} ${x.text}`).join(' | '));
    assertError(both.find((x) => x.status === 409), 409);
    assert.equal((await a.call('GET', `/products/${product.id}`)).body.stock, 1, 'the stock should be taken once');
  } finally { await a.stop(); }
});

// | A hook raises something other than `HttpError` | 500 `internal error`, the write undone, the error logged | 03 |
test('a hook or action that raises something other than HttpError: 500 "internal error", the write undone, the error logged', LONG, async () => {
  const a = await shelfApp();
  assertError(await a.call('POST', '/books', { title: 'crash-after-create' }), 500, 'internal error', 'after_create raising RuntimeError');
  assert.ok(!(await a.call('GET', '/books')).body.some((b) => b.title === 'crash-after-create'), 'the insert should be undone');
  const b = (await a.call('POST', '/books', { title: `before-crash-${uniq()}` })).body;
  assertError(await a.call('POST', `/books/${b.id}/crash`, {}), 500, 'internal error', 'an action raising RuntimeError');
  assert.equal((await a.call('GET', `/books/${b.id}`)).body.title, b.title, 'the action\'s write should be undone');
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(a.log().includes('acceptance-marker-after-create-crash'), `the hook's error should be logged; log:\n${tail(a.log(), 3000)}`);
  assert.ok(a.log().includes('acceptance-marker-action-crash'), 'the action\'s error should be logged');
});

// | Regenerating with a spec that no longer declares hooks for a resource whose `_custom.py` exists | `note:` line;
//   the file is left as it is | 03 |
test('regenerating without the hooks a _custom.py served: a note: line, and the file left as it is', LONG, async () => {
  const g = await generate(notesSpec());
  const path = join(g.dir, 'server', 'note_custom.py');
  writeFileSync(path, `${readFileSync(path, 'utf8')}\n# edited: acceptance\n`);
  const edited = readFileSync(path, 'utf8');
  const r = await generate(notesSpec({ hooks: null, actions: null }), { dir: g.dir });
  assert.ok(nonEmptyLines(r.stdout).some((l) => l.startsWith('note: server/note_custom.py')), `a note: line should name server/note_custom.py; got:\n${r.stdout}`);
  assert.equal(readFileSync(path, 'utf8'), edited);
});

// | A Python app regenerated with `--backend typescript` (or the reverse) | the regeneration plan replaces the listed,
//   unedited files of the other stack; custom files stay | 03 |
test('a Python app regenerated with --backend typescript, and back: the other stack\'s files are replaced; custom files stay', LONG, async () => {
  const spec = notesSpec();
  const pyCustom = `"""Hooks and actions for Note, written by hand for the acceptance tests."""\n\nfrom server.hooks import HookContext\nfrom server.models.note import CreateNote, Note\n\n\ndef before_create(input: CreateNote, ctx: HookContext) -> CreateNote:\n    """Leave the input as it is."""\n    _ = ctx\n    return input\n\n\ndef archive(row: Note, body: object, ctx: HookContext) -> Note:\n    """Answer the row."""\n    _ = (body, ctx)\n    return row\n`;
  const g = await generate(spec, { files: { 'server/note_custom.py': pyCustom } });
  const py = renderPy(spec);
  const ts = renderTs(spec);
  const pyOnly = [...py.keys()].filter((p) => !ts.has(p));
  const tsOnly = [...ts.keys()].filter((p) => !py.has(p));
  assert.ok(pyOnly.length > 0 && tsOnly.length > 0);

  const toTs = await generate(spec, { dir: g.dir, backend: 'typescript' });
  assert.ok(isTsApp(g.dir), `the app should now be the TypeScript app\n${tail(out(toTs))}`);
  for (const p of pyOnly) assert.ok(!existsSync(join(g.dir, p)), `${p} (Python, listed and unedited) should be replaced`);
  for (const [p, text] of ts) assert.equal(readFileSync(join(g.dir, p), 'utf8'), text, `${p} should be the TypeScript render`);
  assert.equal(readFileSync(join(g.dir, 'server', 'note_custom.py'), 'utf8'), pyCustom, 'the Python custom file stays');
  assert.ok(existsSync(join(g.dir, 'src', 'server', 'note.custom.ts')), 'the TypeScript app gets its own custom stub');
  const tsCustom = readFileSync(join(g.dir, 'src', 'server', 'note.custom.ts'), 'utf8');

  const back = await generate(spec, { dir: g.dir, backend: 'python' });
  assert.ok(isPythonApp(g.dir), `the app should be the Python app again\n${tail(out(back))}`);
  for (const p of tsOnly) assert.ok(!existsSync(join(g.dir, p)), `${p} (TypeScript, listed and unedited) should be replaced`);
  for (const [p, text] of py) assert.equal(readFileSync(join(g.dir, p), 'utf8'), text, `${p} should be the Python render`);
  assert.equal(readFileSync(join(g.dir, 'server', 'note_custom.py'), 'utf8'), pyCustom, 'the Python custom file stays');
  assert.equal(readFileSync(join(g.dir, 'src', 'server', 'note.custom.ts'), 'utf8'), tsCustom, 'the TypeScript custom file stays');
});

// | A spec change that only moves a field's `min`/`max` | Pydantic enforces the new bound at once; the database check
//   of an existing database is not migrated | 01 |
test('a spec change that only moves a max: the new bound is enforced at once', LONG, async () => {
  const base = notesSpec({ hooks: null, actions: null, tag: false, max: 99 });
  const g = await generate(base);
  await generate(notesSpec({ hooks: null, actions: null, tag: false, max: 50 }), { dir: g.dir });
  const a = await startApp(g.dir);
  try {
    assertError(await a.call('POST', '/notes', { text: 'x', stars: 60 }), 400, 'stars must be at most 50');
    assert.equal((await a.call('POST', '/notes', { text: 'x', stars: 50 })).status, 201);
  } finally { await a.stop(); }
});

// | `GET /ui/../package.json` (encoded or not) | JSON 404, no file outside `dist/web` | 04 |
test('GET /ui/../package.json, encoded or not, is the JSON 404', LONG, async () => {
  const g = await uiApp();
  const a = await startApp(g.dir);
  try {
    for (const path of ['/ui/../package.json', '/ui/%2e%2e/package.json', '/ui/%2E%2E/package.json', '/ui/..%2fpackage.json', '/ui/%2e%2e%2fpackage.json', '/ui/..%2Fpackage.json', '/ui/.%2e/package.json']) {
      const r = await a.raw('GET', path);
      assert.equal(r.status, 404, `GET ${path}: ${r.status} ${r.text.slice(0, 200)}`);
      assert.deepEqual(r.body, { error: 'not found' }, `GET ${path} should be the JSON 404`);
      assert.ok(!r.text.includes('"scripts"'), 'package.json must not be served');
    }
  } finally { await a.stop(); }
});

// | `--backend python --ui` before `vite build` ran | `/ui/` answers the JSON 404 | 04 |
test('--backend python --ui before vite build ran: /ui/ answers the JSON 404', LONG, async () => {
  const g = await uiApp();
  const copy = join(tempDir('pb-unbuilt-'), 'app');
  const cp = spawnSync('cp', ['-a', g.dir, copy]);
  assert.equal(cp.status, 0, String(cp.stderr));
  rmSync(join(copy, 'dist'), { recursive: true, force: true });
  const a = await startApp(copy);
  try {
    assertError(await a.raw('GET', '/ui/'), 404, 'not found', 'GET /ui/');
    assertError(await a.raw('GET', '/ui/teams'), 404, 'not found', 'GET /ui/teams');
  } finally { await a.stop(); }
});
