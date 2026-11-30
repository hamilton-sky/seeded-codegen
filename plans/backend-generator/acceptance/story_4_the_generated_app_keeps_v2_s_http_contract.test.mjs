// Story 4: The generated app keeps v2's HTTP contract
// Generates fixtures/kitchen.spec.json (Team, Player, HeadCoach, Note, Tag) and calls the app over HTTP.
// Needs network: the CLI runs `npm install`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  KITCHEN_SPEC, LONG, assertError, freshApp, generatedApp, makePlayer, makeTeam, playerBody, portIsFree, sharedApp, startApp, uniq,
} from './helpers.mjs';

after(async () => { try { (await sharedApp()).stop(); } catch {} });

// - [ ] `npm start` in the app starts the server on the port in `PORT` (3000 when unset), and answers any
//       unknown route, including `GET /`, with 404 and `{"error": "..."}`.
test('npm start listens on PORT and answers unknown routes, including GET /, with 404 {"error"}', LONG, async () => {
  const app = await sharedApp();
  assertError(await app.call('GET', '/'), 404, 'GET /');
  assertError(await app.call('GET', '/no-such-thing'), 404, 'GET /no-such-thing');
  assertError(await app.call('POST', '/no-such-thing', {}), 404, 'POST /no-such-thing');
  assertError(await app.call('DELETE', '/teams'), 404, 'DELETE /teams');
});

test('npm start listens on port 3000 when PORT is unset', LONG, async () => {
  const { dir } = await generatedApp(KITCHEN_SPEC);
  assert.ok(await portIsFree(3000), 'port 3000 must be free on this machine for this test');
  const app = await startApp(dir, { env: { PORT: undefined }, port: 3000 });
  try {
    assertError(await app.call('GET', '/'), 404, 'GET / on port 3000');
  } finally { app.stop(); }
});

// - [ ] `POST /<path>` creates a row and returns 201 with the row, including a server-made string `id`;
//       fields with a `default` take it when left out.
test('POST creates a row, returns 201 with a server-made string id, and applies defaults', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const body = playerBody(team.id, { nickname: 'Ace' });
  const r = await app.call('POST', '/players', { ...body, id: 'client-made' });
  assert.equal(r.status, 201, r.text);
  assert.equal(typeof r.body.id, 'string');
  assert.ok(r.body.id.length > 0);
  assert.notEqual(r.body.id, 'client-made', 'the id is made by the server');
  for (const [k, v] of Object.entries(body)) assert.deepEqual(r.body[k], v, `the created row should hold ${k}`);
  assert.equal(r.body.rating, 5, 'rating takes its default');
  assert.equal(r.body.active, true, 'active takes its default');
  assert.equal(r.body.goals, 0, 'goals takes its default');
});

// - [ ] `GET /<path>/:id` returns 200 with the row; `GET`, `PUT`, `PATCH`, `DELETE` and counter actions on an
//       unknown id return 404 with `{"error"}`. Any string is accepted as an id (`/todos/nope` is 404, not 400).
test('GET /<path>/:id returns 200 with the row', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const p = await makePlayer(app, team.id);
  const r = await app.call('GET', `/players/${p.id}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, p);
});

test('GET, PUT, PATCH, DELETE and counter actions on an unknown id return 404 {"error"}; any string is an id', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  for (const id of ['nope', '00000000-0000-0000-0000-000000000000', '12345']) {
    assertError(await app.call('GET', `/players/${id}`), 404, `GET /players/${id}`);
    assertError(await app.call('PUT', `/players/${id}`, playerBody(team.id, { rating: 5, active: true, goals: 0 })), 404, `PUT /players/${id}`);
    assertError(await app.call('PATCH', `/players/${id}`, { name: 'x' }), 404, `PATCH /players/${id}`);
    assertError(await app.call('DELETE', `/players/${id}`), 404, `DELETE /players/${id}`);
    assertError(await app.call('POST', `/players/${id}/score`, { by: 1 }), 404, `POST /players/${id}/score`);
  }
});

// - [ ] Invalid input returns 400 with `{"error": "<message>"}`: a missing required field, a wrong type, an
//       integer field given `1.5`, a number outside `min`/`max`, a bad email, a required string that is blank
//       after trimming, a body that is not a JSON object, an immutable field sent to `PUT` or `PATCH`, a ref
//       field that names no existing parent row.
test('invalid input on create returns 400 {"error": "<message>"}', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const cases = {
    'missing required field name': (() => { const b = playerBody(team.id); delete b.name; return b; })(),
    'missing required field age': (() => { const b = playerBody(team.id); delete b.age; return b; })(),
    'missing ref field teamId': (() => { const b = playerBody(team.id); delete b.teamId; return b; })(),
    'wrong type for a string': playerBody(team.id, { name: 5 }),
    'wrong type for a boolean': playerBody(team.id, { active: 'yes' }),
    'wrong type for an integer': playerBody(team.id, { age: '30' }),
    'integer field given 1.5': playerBody(team.id, { age: 30.5 }),
    'integer below min': playerBody(team.id, { age: 9 }),
    'integer above max': playerBody(team.id, { age: 100 }),
    'number below min': playerBody(team.id, { rating: -0.5 }),
    'number above max': playerBody(team.id, { rating: 10.5 }),
    'bad email': playerBody(team.id, { email: 'not-an-email' }),
    'email with a space': playerBody(team.id, { email: 'a b@example.com' }),
    'blank required string': playerBody(team.id, { name: '   ' }),
    'ref to no existing parent': playerBody('ghost'),
  };
  for (const [what, body] of Object.entries(cases)) assertError(await app.call('POST', '/players', body), 400, what);
  for (const body of [[], null, 5, 'text']) assertError(await app.call('POST', '/players', body), 400, `body ${JSON.stringify(body)}`);
});

test('numbers on the min/max bounds are accepted', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  for (const extra of [{ age: 10, rating: 0 }, { age: 99, rating: 10 }]) {
    const r = await app.call('POST', '/players', playerBody(team.id, extra));
    assert.equal(r.status, 201, `${JSON.stringify(extra)} is within bounds: ${r.text}`);
  }
});

test('an immutable field sent to PUT or PATCH returns 400 and the row keeps its value', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  assertError(await app.call('PATCH', `/teams/${team.id}`, { code: 'changed' }), 400, 'PATCH with immutable code');
  assertError(await app.call('PUT', `/teams/${team.id}`, { name: team.name, code: 'changed' }), 400, 'PUT with immutable code');
  assert.equal((await app.call('GET', `/teams/${team.id}`)).body.code, team.code);
});

test('invalid input on PUT and PATCH returns 400 {"error"}', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const p = await makePlayer(app, team.id);
  for (const [what, body] of Object.entries({
    'integer given 1.5': { age: 1.5 }, 'number above max': { rating: 11 }, 'bad email': { email: 'x@' },
    'blank string': { name: ' ' }, 'wrong type': { active: 1 }, 'ref to no existing parent': { teamId: 'ghost' },
  })) assertError(await app.call('PATCH', `/players/${p.id}`, body), 400, `PATCH ${what}`);
  assertError(await app.call('PATCH', `/players/${p.id}`, [1]), 400, 'PATCH with an array body');
  const full = { name: 'N', email: `${uniq('e')}@example.com`, age: 20, rating: 1, active: true, goals: 0, teamId: team.id };
  assertError(await app.call('PUT', `/players/${p.id}`, { ...full, teamId: 'ghost' }), 400, 'PUT ref to no existing parent');
  assertError(await app.call('PUT', `/players/${p.id}`, { ...full, age: 2.5 }), 400, 'PUT integer given 2.5');
  assert.deepEqual((await app.call('GET', `/players/${p.id}`)).body, p, 'a refused update leaves the row unchanged');
});

// - [ ] `PUT` needs every required field and every field with a default (an immutable field may be left out);
//       optional fields left out are cleared. `PATCH` changes only the fields sent.
test('PUT needs every required field and every field with a default', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const p = await makePlayer(app, team.id);
  const full = { name: 'Full', email: `${uniq('e')}@example.com`, age: 40, rating: 7.5, active: false, goals: 2, teamId: team.id };
  for (const key of Object.keys(full)) {
    const body = { ...full };
    delete body[key];
    assertError(await app.call('PUT', `/players/${p.id}`, body), 400, `PUT without ${key}`);
  }
  const r = await app.call('PUT', `/players/${p.id}`, full);
  assert.equal(r.status, 200, r.text);
  for (const [k, v] of Object.entries(full)) assert.deepEqual(r.body[k], v, `PUT should set ${k}`);
  assert.equal(r.body.id, p.id);
});

test('PUT may leave out an immutable field, which keeps its value', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const name = uniq('renamed');
  const r = await app.call('PUT', `/teams/${team.id}`, { name });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.name, name);
  assert.equal(r.body.code, team.code);
});

test('PUT clears optional fields left out', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app, { founded: 1900 });
  assert.equal(team.founded, 1900);
  const r = await app.call('PUT', `/teams/${team.id}`, { name: team.name });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.founded ?? null, null, 'founded should be cleared');
  assert.equal((await app.call('GET', `/teams/${team.id}`)).body.founded ?? null, null, 'founded stays cleared');
  const t2 = await makeTeam(app);
  const p = await makePlayer(app, t2.id, { nickname: 'Ace' });
  const q = await app.call('PUT', `/players/${p.id}`, { name: p.name, email: p.email, age: p.age, rating: p.rating, active: p.active, goals: p.goals, teamId: p.teamId });
  assert.equal(q.status, 200, q.text);
  assert.equal(q.body.nickname ?? null, null, 'nickname should be cleared');
});

test('PATCH changes only the fields sent', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const p = await makePlayer(app, team.id, { nickname: 'Ace', rating: 3 });
  const r = await app.call('PATCH', `/players/${p.id}`, { age: 41 });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body, { ...p, age: 41 });
  assert.deepEqual((await app.call('GET', `/players/${p.id}`)).body, { ...p, age: 41 });
});

// - [ ] `DELETE` returns 204 with no body; the row is gone afterwards.
test('DELETE returns 204 with no body and the row is gone', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const p = await makePlayer(app, team.id);
  const r = await app.call('DELETE', `/players/${p.id}`);
  assert.equal(r.status, 204);
  assert.equal(r.text, '');
  assertError(await app.call('GET', `/players/${p.id}`), 404, 'GET after DELETE');
  assert.ok(!(await app.call('GET', '/players')).body.some((x) => x.id === p.id), 'the row is no longer listed');
});

// - [ ] 409 with `{"error"}` for: a duplicate value in a `unique` field (on create, replace and update; a row
//       may keep its own value), deleting a parent that still has `restrict` children, and a counter that would
//       pass its floor or ceiling (the value is left unchanged).
test('409 for a duplicate unique value on create, replace and update; a row may keep its own value', LONG, async () => {
  const app = await sharedApp();
  const a = await makeTeam(app);
  const b = await makeTeam(app);
  assertError(await app.call('POST', '/teams', { name: a.name, code: uniq('c') }), 409, 'create with a duplicate name');
  assertError(await app.call('PUT', `/teams/${b.id}`, { name: a.name }), 409, 'replace with a duplicate name');
  assertError(await app.call('PATCH', `/teams/${b.id}`, { name: a.name }), 409, 'update with a duplicate name');
  assert.equal((await app.call('GET', `/teams/${b.id}`)).body.name, b.name, 'the refused row keeps its name');
  assert.equal((await app.call('PUT', `/teams/${a.id}`, { name: a.name })).status, 200, 'replace keeping its own value');
  assert.equal((await app.call('PATCH', `/teams/${a.id}`, { name: a.name })).status, 200, 'update keeping its own value');
  const p = await makePlayer(app, a.id);
  assertError(await app.call('POST', '/players', playerBody(a.id, { email: p.email })), 409, 'create with a duplicate email');
});

test('409 for deleting a parent that still has restrict children', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const c = await app.call('POST', '/head-coaches', { name: 'Coach', teamId: team.id });
  assert.equal(c.status, 201, c.text);
  assertError(await app.call('DELETE', `/teams/${team.id}`), 409, 'DELETE a team with a head coach');
  assert.equal((await app.call('GET', `/teams/${team.id}`)).status, 200, 'the team is still there');
  assert.equal((await app.call('DELETE', `/head-coaches/${c.body.id}`)).status, 204);
  assert.equal((await app.call('DELETE', `/teams/${team.id}`)).status, 204, 'with no children left the delete succeeds');
});

test('409 for a counter that would pass its floor or ceiling, value unchanged', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const p = await makePlayer(app, team.id, { goals: 4 });
  assertError(await app.call('POST', `/players/${p.id}/score`, { by: 7 }), 409, 'past the ceiling');
  assert.equal((await app.call('GET', `/players/${p.id}`)).body.goals, 4);
  assertError(await app.call('POST', `/players/${p.id}/score`, { by: -5 }), 409, 'past the floor');
  assert.equal((await app.call('GET', `/players/${p.id}`)).body.goals, 4);
  assert.equal((await app.call('POST', `/players/${p.id}/score`, { by: 6 })).body.goals, 10, 'up to the ceiling is allowed');
  assert.equal((await app.call('POST', `/players/${p.id}/score`, { by: -10 })).body.goals, 0, 'down to the floor is allowed');
});

// - [ ] Deleting a parent with `cascade` children deletes the children too.
test('deleting a parent with cascade children deletes the children too', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const other = await makeTeam(app);
  const p1 = await makePlayer(app, team.id);
  const p2 = await makePlayer(app, team.id);
  const keep = await makePlayer(app, other.id);
  assert.equal((await app.call('DELETE', `/teams/${team.id}`)).status, 204);
  assertError(await app.call('GET', `/players/${p1.id}`), 404, 'first child after cascade');
  assertError(await app.call('GET', `/players/${p2.id}`), 404, 'second child after cascade');
  assert.equal((await app.call('GET', `/players/${keep.id}`)).status, 200, 'another parent\'s child stays');
});

// - [ ] `list` returns an array; with `filters`, `?<field>=<value>` keeps exact matches (booleans as
//       `true`/`false`, numbers as decimals); with `sort`, rows are ordered by that field
//       (case-insensitively when asked); with `paginate`, `?limit=&offset=` returns `{items, total}`, the
//       default limit applies when `limit` is left out, and a limit above the maximum or a value that is not a
//       non-negative integer is 400.
test('list returns an array of the rows', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const r = await app.call('GET', '/teams');
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body));
  assert.deepEqual(r.body.find((t) => t.id === team.id), team);
});

test('filters keep exact matches: booleans as true/false', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const on = await makePlayer(app, team.id, { active: true });
  const off = await makePlayer(app, team.id, { active: false });
  const f = await app.call('GET', '/players?active=false');
  assert.equal(f.status, 200);
  assert.ok(f.body.some((x) => x.id === off.id));
  assert.ok(!f.body.some((x) => x.id === on.id));
  assert.ok(f.body.every((x) => x.active === false));
  const t = await app.call('GET', '/players?active=true');
  assert.ok(t.body.some((x) => x.id === on.id) && t.body.every((x) => x.active === true));
});

test('filters keep exact matches: numbers as decimals, strings exactly', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const other = await makeTeam(app);
  const a = await makePlayer(app, team.id, { rating: 7.25 });
  const b = await makePlayer(app, team.id, { rating: 7 });
  const c = await makePlayer(app, other.id, { rating: 7.25 });
  const r = await app.call('GET', '/players?rating=7.25');
  assert.equal(r.status, 200);
  assert.ok(r.body.some((x) => x.id === a.id) && r.body.some((x) => x.id === c.id));
  assert.ok(!r.body.some((x) => x.id === b.id));
  assert.ok(r.body.every((x) => x.rating === 7.25));
  const byTeam = await app.call('GET', `/players?teamId=${team.id}`);
  assert.deepEqual(byTeam.body.map((x) => x.id).sort(), [a.id, b.id].sort());
});

test('sort orders rows by the field, case-insensitively when asked', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const s = uniq('s');
  for (const name of [`carl-${s}`, `alice-${s}`, `Bob-${s}`]) await makePlayer(app, team.id, { name });
  const r = await app.call('GET', `/players?teamId=${team.id}`);
  assert.deepEqual(r.body.map((x) => x.name), [`alice-${s}`, `Bob-${s}`, `carl-${s}`]);
  const mine = (await app.call('GET', '/players')).body.filter((x) => x.teamId === team.id).map((x) => x.name);
  assert.deepEqual(mine, [`alice-${s}`, `Bob-${s}`, `carl-${s}`], 'the unfiltered list keeps the same order');
});

test('sort orders rows by the field (case-sensitive sort)', LONG, async () => {
  const app = await freshApp();
  try {
    for (const label of ['pear', 'apple', 'fig', 'banana']) assert.equal((await app.call('POST', '/tags', { label })).status, 201);
    const r = await app.call('GET', '/tags');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.map((x) => x.label), ['apple', 'banana', 'fig', 'pear']);
  } finally { app.stop(); }
});

test('paginate: ?limit=&offset= returns {items, total} and the default limit applies', LONG, async () => {
  const app = await freshApp();
  try {
    const texts = ['n1', 'n2', 'n3', 'n4', 'n5'];
    for (const text of texts) assert.equal((await app.call('POST', '/notes', { text })).status, 201);
    const d = await app.call('GET', '/notes');
    assert.equal(d.status, 200);
    assert.equal(d.body.total, 5);
    assert.equal(d.body.items.length, 2, 'the default limit (2) applies when limit is left out');
    const page = await app.call('GET', '/notes?limit=2&offset=1');
    assert.equal(page.status, 200);
    assert.equal(page.body.total, 5);
    assert.equal(page.body.items.length, 2);
    const whole = await app.call('GET', '/notes?limit=100');
    assert.equal(whole.body.items.length, 5);
    assert.deepEqual(page.body.items, whole.body.items.slice(1, 3), 'offset skips rows of the same order');
    const tail = await app.call('GET', '/notes?limit=3&offset=4');
    assert.equal(tail.body.items.length, 1);
    assert.deepEqual((await app.call('GET', '/notes?offset=9')).body, { items: [], total: 5 });
  } finally { app.stop(); }
});

test('paginate: a limit above the maximum or a value that is not a non-negative integer is 400', LONG, async () => {
  const app = await sharedApp();
  for (const q of ['limit=101', 'limit=-1', 'limit=abc', 'limit=1.5', 'offset=-1', 'offset=1.5', 'offset=abc']) {
    assertError(await app.call('GET', `/notes?${q}`), 400, `GET /notes?${q}`);
  }
  assert.equal((await app.call('GET', '/notes?limit=100&offset=0')).status, 200, 'limit at the maximum is fine');
  assert.equal((await app.call('GET', '/notes?limit=0')).status, 200, 'limit 0 is a non-negative integer');
});

// - [ ] A ref with `nestedList` adds `GET /<parent path>/:id/<path>` listing that parent's rows (404 for an
//       unknown parent).
test('a nestedList ref lists the parent\'s rows and is 404 for an unknown parent', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const other = await makeTeam(app);
  const a = await makePlayer(app, team.id);
  await makePlayer(app, other.id);
  const r = await app.call('GET', `/teams/${team.id}/players`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.map((x) => x.id), [a.id]);
  assert.deepEqual((await app.call('GET', `/teams/${(await makeTeam(app)).id}/players`)).body, [], 'a parent with no rows lists none');
  assertError(await app.call('GET', '/teams/nope/players'), 404, 'unknown parent');
});

// - [ ] A counter adds `POST /<path>/:id/<action>` with `{"<input>": <integer>}`; a non-integer or missing
//       input is 400; the updated row is returned with 200.
test('a counter adds POST /<path>/:id/<action> returning the updated row with 200', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const p = await makePlayer(app, team.id);
  const r = await app.call('POST', `/players/${p.id}/score`, { by: 3 });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body, { ...p, goals: 3 });
  const s = await app.call('POST', `/players/${p.id}/score`, { by: -1 });
  assert.equal(s.body.goals, 2);
  assert.equal((await app.call('GET', `/players/${p.id}`)).body.goals, 2);
});

test('a counter with a non-integer or missing input is 400', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const p = await makePlayer(app, team.id);
  for (const body of [{}, { by: 1.5 }, { by: '2' }, { by: null }, { other: 1 }, [1]]) {
    assertError(await app.call('POST', `/players/${p.id}/score`, body), 400, `counter body ${JSON.stringify(body)}`);
  }
  assert.equal((await app.call('GET', `/players/${p.id}`)).body.goals, 0, 'refused counters leave the value unchanged');
});
