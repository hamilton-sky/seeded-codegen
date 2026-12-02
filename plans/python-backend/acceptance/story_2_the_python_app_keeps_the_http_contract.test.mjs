// Story 2: The Python app keeps the HTTP contract
// One app generated from the kitchen spec (helpers.mjs) with --backend python, started with `npm start`.
// Needs the network (pip install) and Python 3.13.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  ISO_UTC, LONG, assertError, kitchenPy, makePlayer, makeTeam, playerBody, python, sharedApp, startApp, tempDir, uniq,
} from './helpers.mjs';

const app = () => sharedApp('kitchen', kitchenPy);
/** A fresh app (a fresh in-memory database) from the once-generated kitchen app. */
const freshApp = async (env) => startApp((await kitchenPy()).dir, { env });

const TEAM_KEYS = ['id', 'createdAt', 'name', 'code', 'founded'].sort();
const PLAYER_KEYS = ['id', 'createdAt', 'name', 'email', 'nickname', 'born', 'position', 'age', 'rating', 'active', 'goals', 'teamId'].sort();

// - [ ] Same routes, per resource and only for its declared operations: `POST /<path>` (201 and the row),
//   `GET /<path>` (an array, or `{"items": [...], "total": N}` with `paginate`), `GET /<path>/:id`,
//   `PUT /<path>/:id` (optional fields left out are cleared to `null`), `PATCH /<path>/:id`, `DELETE /<path>/:id`
//   (204, empty body), `GET /<parent>/:id/<child path>` for a `nestedList` ref, `POST /<path>/:id/<counter action>`.
test('same routes: POST 201 and the row, GET list and one, PUT clears left-out optional fields, PATCH, DELETE 204 empty', LONG, async () => {
  const a = await app();
  const created = await a.call('POST', '/teams', { name: uniq('team'), code: 'C1', founded: 1901 });
  assert.equal(created.status, 201, created.text);
  const t = created.body;
  assert.equal(t.founded, 1901);
  const list = await a.call('GET', '/teams');
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.body) && list.body.some((x) => x.id === t.id), `GET /teams should be an array holding the row; got ${list.text}`);
  const one = await a.call('GET', `/teams/${t.id}`);
  assert.equal(one.status, 200);
  assert.deepEqual(one.body, t, 'GET /teams/:id should answer the created row');
  const name2 = uniq('renamed');
  const put = await a.call('PUT', `/teams/${t.id}`, { name: name2 });
  assert.equal(put.status, 200, put.text);
  assert.deepEqual(put.body, { ...t, name: name2, founded: null }, 'PUT should clear the left-out optional founded to null and keep the immutable code');
  const patch = await a.call('PATCH', `/teams/${t.id}`, { founded: 1999 });
  assert.equal(patch.status, 200, patch.text);
  assert.deepEqual(patch.body, { ...t, name: name2, founded: 1999 }, 'PATCH should change only what it is sent');
  assert.deepEqual((await a.call('GET', `/teams/${t.id}`)).body, patch.body, 'the PATCH should be stored');
  const del = await a.call('DELETE', `/teams/${t.id}`);
  assert.equal(del.status, 204);
  assert.equal(del.text, '', 'DELETE should answer an empty body');
  assertError(await a.call('GET', `/teams/${t.id}`), 404, 'Team not found', 'GET after DELETE');
});

test('same routes: a paginated list is {"items": [...], "total": N}, a nestedList ref has its child list, a counter has its action', LONG, async () => {
  const a = await app();
  const note = await a.call('POST', '/notes', { text: 'hello' });
  assert.equal(note.status, 201, note.text);
  const notes = await a.call('GET', '/notes');
  assert.equal(notes.status, 200);
  assert.deepEqual(Object.keys(notes.body ?? {}).sort(), ['items', 'total'], `GET /notes should be {"items", "total"}; got ${notes.text}`);
  assert.ok(Array.isArray(notes.body.items) && Number.isInteger(notes.body.total) && notes.body.total >= 1);

  const team = await makeTeam(a);
  const other = await makeTeam(a);
  const p1 = await makePlayer(a, team.id);
  const p2 = await makePlayer(a, team.id);
  await makePlayer(a, other.id);
  const nested = await a.call('GET', `/teams/${team.id}/players`);
  assert.equal(nested.status, 200, nested.text);
  assert.deepEqual(nested.body.map((p) => p.id).sort(), [p1.id, p2.id].sort(), 'GET /teams/:id/players should list exactly that team\'s players');

  const scored = await a.call('POST', `/players/${p1.id}/score`, { by: 3 });
  assert.equal(scored.status, 200, scored.text);
  assert.deepEqual(scored.body, { ...p1, goals: 3 }, 'the counter should answer the row with the new value');
  assert.equal((await a.call('GET', `/players/${p1.id}`)).body.goals, 3);
});

test('same routes: only the declared operations are served; the others are 404 "not found"', LONG, async () => {
  const a = await app();
  const tag = await a.call('POST', '/tags', { label: 'x' });
  assert.equal(tag.status, 201, tag.text);
  const team = await makeTeam(a);
  const coach = await a.call('POST', '/head-coaches', { name: 'Coach', teamId: team.id });
  assert.equal(coach.status, 201, coach.text);
  const note = (await a.call('POST', '/notes', { text: 'n' })).body;
  for (const [method, path, body] of [
    ['GET', `/tags/${tag.body.id}`], ['DELETE', `/tags/${tag.body.id}`], ['PATCH', `/tags/${tag.body.id}`, { label: 'y' }],
    ['PUT', `/head-coaches/${coach.body.id}`, { name: 'x', teamId: team.id }], ['PATCH', `/head-coaches/${coach.body.id}`, { name: 'x' }],
    ['DELETE', `/notes/${note.id}`], ['PATCH', `/notes/${note.id}`, { text: 'x' }],
    ['POST', `/teams/${team.id}`, {}], ['DELETE', '/teams'], ['PUT', '/teams', {}],
    ['GET', `/teams/${team.id}/head-coaches`], ['POST', `/teams/${team.id}/score`, { by: 1 }],
  ]) {
    assertError(await a.call(method, path, body), 404, 'not found', `${method} ${path}`);
  }
});

// - [ ] A row is JSON with the spec's field names (camelCase, refs included), `id` (a string) and `createdAt` (an
//   ISO 8601 UTC string, as the TypeScript app's); an optional field never set is `null`, never left out.
test('a row is JSON with the spec\'s field names, a string id and an ISO 8601 UTC createdAt; an optional field never set is null', LONG, async () => {
  const a = await app();
  const before = Date.now();
  const team = await makeTeam(a);
  assert.deepEqual(Object.keys(team).sort(), TEAM_KEYS, `a team row's keys; got ${JSON.stringify(team)}`);
  assert.equal(team.founded, null, 'an optional field never set should be null');
  const p = await makePlayer(a, team.id);
  assert.deepEqual(Object.keys(p).sort(), PLAYER_KEYS, `a player row's keys (camelCase, the ref teamId included); got ${JSON.stringify(p)}`);
  assert.equal(typeof p.id, 'string');
  assert.ok(p.id.length > 0);
  assert.notEqual(p.id, team.id);
  assert.match(p.createdAt, ISO_UTC, `createdAt should be written as the TypeScript app writes it (toISOString); got ${p.createdAt}`);
  const at = Date.parse(p.createdAt);
  assert.ok(at >= before - 120000 && at <= Date.now() + 120000, `createdAt should be the time of the insert, in UTC; got ${p.createdAt}`);
  assert.equal(p.teamId, team.id);
  assert.deepEqual([p.nickname, p.born, p.position], [null, null, null], 'optional fields never set should be null');
  assert.deepEqual([p.rating, p.active, p.goals], [5, true, 0], 'defaults should be applied');
  assert.deepEqual((await a.call('GET', `/players/${p.id}`)).body, p, 'GET answers the same row');
  const listed = (await a.call('GET', `/teams/${team.id}/players`)).body.find((x) => x.id === p.id);
  assert.deepEqual(listed, p, 'a listed row is the same JSON');
});

// - [ ] Lists come back in creation order (`createdAt`, then `id`), or by the spec's `sort` field first
//   (`caseInsensitive` compares lower case); `?limit=&offset=` and exact-match filters behave as
//   `backend-runtime/list.ts` does, including its messages.
test('lists come back in creation order, or by the sort field first (caseInsensitive compares lower case)', LONG, async () => {
  const a = await freshApp();
  try {
    const teams = [];
    for (const n of ['m', 'b', 'z', 'a', 'k']) teams.push(await makeTeam(a, { name: `${n}-${uniq()}` }));
    assert.deepEqual((await a.call('GET', '/teams')).body.map((t) => t.id), teams.map((t) => t.id), 'a list without sort should be in creation order');

    const labels = ['b2', 'a1', 'c3', 'a1'];
    const tags = [];
    for (const label of labels) tags.push((await a.call('POST', '/tags', { label })).body);
    const listed = (await a.call('GET', '/tags')).body;
    assert.deepEqual(listed.map((t) => t.label), ['a1', 'a1', 'b2', 'c3'], 'tags should be sorted by label');
    assert.deepEqual(listed.slice(0, 2).map((t) => t.id), [tags[1].id, tags[3].id], 'rows with the same sort value keep creation order');

    const team = teams[0];
    for (const name of ['bob', 'Alice', 'carl', 'ALAN']) await makePlayer(a, team.id, { name });
    assert.deepEqual((await a.call('GET', `/players?teamId=${team.id}`)).body.map((p) => p.name), ['ALAN', 'Alice', 'bob', 'carl'],
      'a caseInsensitive sort should compare lower case');
  } finally { await a.stop(); }
});

test('?limit=&offset= behave as backend-runtime/list.ts does, including its messages', LONG, async () => {
  const a = await freshApp();
  try {
    for (let i = 1; i <= 5; i++) assert.equal((await a.call('POST', '/notes', { text: `n${i}` })).status, 201);
    const texts = async (q) => {
      const r = await a.call('GET', `/notes${q}`);
      assert.equal(r.status, 200, `GET /notes${q}: ${r.text}`);
      return [r.body.items.map((n) => n.text), r.body.total];
    };
    assert.deepEqual(await texts(''), [['n1', 'n2'], 5], 'the default limit is 2');
    assert.deepEqual(await texts('?limit=3&offset=1'), [['n2', 'n3', 'n4'], 5]);
    assert.deepEqual(await texts('?offset=4'), [['n5'], 5]);
    assert.deepEqual(await texts('?offset=10'), [[], 5]);
    assert.deepEqual(await texts('?limit=0'), [[], 5]);
    assert.deepEqual(await texts('?limit=100'), [['n1', 'n2', 'n3', 'n4', 'n5'], 5]);
    for (const [q, message] of [
      ['?limit=abc', 'limit must be a non-negative integer'],
      ['?limit=-1', 'limit must be a non-negative integer'],
      ['?limit=1.5', 'limit must be a non-negative integer'],
      ['?limit=', 'limit must be a non-negative integer'],
      ['?limit=101', 'limit must be at most 100'],
      ['?offset=-1', 'offset must be a non-negative integer'],
      ['?offset=x', 'offset must be a non-negative integer'],
      ['?offset=99999999999999999999', 'offset must be a non-negative integer'],
    ]) assertError(await a.call('GET', `/notes${q}`), 400, message, `GET /notes${q}`);
  } finally { await a.stop(); }
});

test('exact-match filters behave as backend-runtime/list.ts does', LONG, async () => {
  const a = await freshApp();
  try {
    const t1 = await makeTeam(a);
    const t2 = await makeTeam(a);
    const p1 = await makePlayer(a, t1.id, { rating: 7.25, active: false });
    const p2 = await makePlayer(a, t1.id, { rating: 7 });
    const p3 = await makePlayer(a, t2.id, { rating: 7.25 });
    const ids = async (q) => {
      const r = await a.call('GET', `/players${q}`);
      assert.equal(r.status, 200, `GET /players${q}: ${r.text}`);
      return r.body.map((p) => p.id).sort();
    };
    assert.deepEqual(await ids(`?teamId=${t1.id}`), [p1.id, p2.id].sort());
    assert.deepEqual(await ids('?active=false'), [p1.id]);
    assert.deepEqual(await ids('?active=true'), [p2.id, p3.id].sort());
    assert.deepEqual(await ids('?rating=7.25'), [p1.id, p3.id].sort());
    assert.deepEqual(await ids('?rating=7'), [p2.id]);
    assert.deepEqual(await ids(`?rating=7.25&teamId=${t2.id}`), [p3.id], 'filters combine');
    assert.deepEqual(await ids('?teamId=nope'), []);
    assert.deepEqual(await ids('?rating=abc'), [], 'a value that is not of the field\'s type matches nothing');
    assert.deepEqual(await ids('?active=1'), []);
    assert.deepEqual(await ids(`?teamId=${t2.id}&teamId=${t1.id}`), [p3.id], 'a repeated key uses its first value');
    assert.deepEqual(await ids('?name=whatever'), [p1.id, p2.id, p3.id].sort(), 'a query key that is not a filter is ignored');
  } finally { await a.stop(); }
});

// - [ ] Every error body is `{"error": "<message>"}`. The 400 messages are the zod output's, first failing rule
//   first, fields in declaration order (fields, then refs): `<f> is required`, `<f> must be a string`, ...
//   `the body must be a JSON object`, `the body is not valid JSON`; a counter's `<input> must be an integer`.
//   Unknown body keys are ignored.
test('every 400 is {"error": "<message>"} with the zod message of the first failing rule', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  const p = (extra) => playerBody(team.id, extra);
  const cases = [
    ['POST', '/players', p({ name: undefined }), 'name is required'],
    ['POST', '/players', p({ name: 5 }), 'name must be a string'],
    ['POST', '/players', p({ age: 'x' }), 'age must be a number'],
    ['POST', '/players', p({ rating: '5' }), 'rating must be a number'],
    ['POST', '/players', p({ active: 'yes' }), 'active must be true or false'],
    ['POST', '/players', p({ name: 'a\u0000b' }), 'name must not contain a NUL character'],
    ['POST', '/teams', { name: 'x'.repeat(801), code: 'c' }, 'name must be at most 800 characters'],
    ['POST', '/players', p({ name: '   ' }), 'name must not be blank'],
    ['POST', '/players', p({ email: 'not-an-email' }), 'email must be an email'],
    ['POST', '/players', p({ born: '2031-02-30' }), 'born must be a date written YYYY-MM-DD'],
    ['POST', '/players', p({ born: '31/01/2031' }), 'born must be a date written YYYY-MM-DD'],
    ['POST', '/players', p({ position: 'goalie' }), 'position must be one of keeper, defender, forward'],
    ['POST', '/players', p({ age: 20.5 }), 'age must be an integer'],
    ['POST', '/players', p({ age: 9 }), 'age must be at least 10'],
    ['POST', '/players', p({ age: 100 }), 'age must be at most 99'],
    ['POST', '/players', p({ rating: 10.5 }), 'rating must be at most 10'],
    ['POST', '/players', p({ rating: -0.5 }), 'rating must be at least 0'],
    ['POST', '/players', p({ goals: 2147483648 }), 'goals must be at most 2147483647'],
    ['POST', '/players', p({ goals: -2147483649 }), 'goals must be at least -2147483648'],
    ['PATCH', `/teams/${team.id}`, { code: 'other' }, 'code cannot be changed'],
    ['PUT', `/teams/${team.id}`, { name: uniq(), code: 'other' }, 'code cannot be changed'],
    ['POST', '/teams', [1, 2], 'the body must be a JSON object'],
    ['POST', '/teams', 'text', 'the body must be a JSON object'],
    ['POST', '/teams', null, 'the body must be a JSON object'],
  ];
  for (const [method, path, body, message] of cases) {
    assertError(await a.call(method, path, body), 400, message, `${method} ${path} ${JSON.stringify(body)?.slice(0, 80)}`);
  }
  assertError(await a.send('POST', '/teams', '{"name": "x",'), 400, 'the body is not valid JSON', 'a body that is not JSON');
  const player = await makePlayer(a, team.id);
  for (const body of [{ by: 1.5 }, { by: '1' }, {}, { by: null }, { by: true }]) {
    assertError(await a.call('POST', `/players/${player.id}/score`, body), 400, 'by must be an integer', `score ${JSON.stringify(body)}`);
  }
});

test('the first failing rule comes first, fields in declaration order (fields, then refs)', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  const cases = [
    [{}, 'name is required'],
    [{ email: 'bad', age: 5, teamId: team.id }, 'name is required'],
    [{ name: 'x', email: 'bad', age: 5, teamId: team.id }, 'email must be an email'],
    [{ name: 'x', email: `${uniq()}@example.com`, nickname: 4, age: 5, teamId: team.id }, 'nickname must be a string'],
    [{ name: 'x', email: `${uniq()}@example.com`, age: 5, rating: 11, teamId: team.id }, 'age must be at least 10'],
    [{ name: 'x', email: `${uniq()}@example.com`, age: 30 }, 'teamId is required'],
    [{ name: 'x', email: `${uniq()}@example.com`, age: 30, goals: 'many' }, 'goals must be a number'],
    [{ name: 'x', email: '   ', age: 30, teamId: team.id }, 'email must not be blank'],
  ];
  for (const [body, message] of cases) assertError(await a.call('POST', '/players', body), 400, message, `POST /players ${JSON.stringify(body)}`);
  // Inside one field: NUL before length, length before blank.
  assertError(await a.call('POST', '/teams', { name: `\u0000${'x'.repeat(900)}`, code: 'c' }), 400, 'name must not contain a NUL character');
  assertError(await a.call('POST', '/teams', { name: ' '.repeat(801), code: 'c' }), 400, 'name must be at most 800 characters');
});

test('unknown body keys are ignored', LONG, async () => {
  const a = await app();
  const r = await a.call('POST', '/teams', { name: uniq(), code: 'c', zzUnknown: 'x', id: 'chosen-id', createdAt: '2000-01-01T00:00:00.000Z' });
  assert.equal(r.status, 201, r.text);
  assert.deepEqual(Object.keys(r.body).sort(), TEAM_KEYS);
  assert.notEqual(r.body.id, 'chosen-id', 'the id is the app\'s, not the body\'s');
  assert.notEqual(r.body.createdAt, '2000-01-01T00:00:00.000Z');
});

// - [ ] 404: `<Name> not found` for an unknown id (on every route that takes one), `not found` for any path or
//   method the app does not serve (never a 405). 409: `<f> must be unique`; `the row still has <child path>; delete
//   them first` (restrict); `<f> cannot go below <floor>` / `<f> cannot go above <ceiling>` (counter, row
//   unchanged). 400: `<f> does not match an existing row in <parent path>` (a ref to a missing row).
test('404 "<Name> not found" for an unknown id on every route that takes one', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  for (const [method, path, body, message] of [
    ['GET', '/teams/nope', undefined, 'Team not found'],
    ['PUT', '/teams/nope', { name: uniq() }, 'Team not found'],
    ['PATCH', '/teams/nope', { founded: 1 }, 'Team not found'],
    ['DELETE', '/teams/nope', undefined, 'Team not found'],
    ['GET', '/teams/nope/players', undefined, 'Team not found'],
    ['GET', '/players/nope', undefined, 'Player not found'],
    ['PUT', '/players/nope', playerBody(team.id), 'Player not found'],
    ['PATCH', '/players/nope', { name: 'x' }, 'Player not found'],
    ['DELETE', '/players/nope', undefined, 'Player not found'],
    ['POST', '/players/nope/score', { by: 1 }, 'Player not found'],
    ['GET', '/head-coaches/nope', undefined, 'HeadCoach not found'],
    ['DELETE', '/head-coaches/nope', undefined, 'HeadCoach not found'],
    ['GET', '/notes/nope', undefined, 'Note not found'],
  ]) assertError(await a.call(method, path, body), 404, message, `${method} ${path}`);
});

test('404 "not found" for any path or method the app does not serve, never a 405', LONG, async () => {
  const a = await app();
  for (const [method, path] of [
    ['GET', '/'], ['GET', '/nope'], ['GET', '/teams/x/y/z'], ['POST', '/nope'], ['DELETE', '/players'],
    ['PATCH', '/teams'], ['PUT', '/notes'], ['OPTIONS', '/nope'], ['GET', '/docs'], ['GET', '/openapi.json'], ['GET', '/redoc'],
  ]) assertError(await a.raw(method, path), 404, 'not found', `${method} ${path}`);
});

test('409 for a unique value taken, a restricted delete and a counter out of bounds (row unchanged); 400 for a ref to a missing row', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  assertError(await a.call('POST', '/teams', { name: team.name, code: 'c' }), 409, 'name must be unique', 'a duplicate team name');
  const other = await makeTeam(a);
  assertError(await a.call('PATCH', `/teams/${other.id}`, { name: team.name }), 409, 'name must be unique', 'a duplicate name in PATCH');
  assertError(await a.call('PUT', `/teams/${other.id}`, { name: team.name }), 409, 'name must be unique', 'a duplicate name in PUT');
  const p = await makePlayer(a, team.id);
  assertError(await a.call('POST', '/players', playerBody(team.id, { email: p.email })), 409, 'email must be unique', 'a duplicate email');

  const coach = await a.call('POST', '/head-coaches', { name: 'Coach', teamId: other.id });
  assert.equal(coach.status, 201, coach.text);
  assertError(await a.call('DELETE', `/teams/${other.id}`), 409, 'the row still has head-coaches; delete them first', 'a restricted delete');
  assert.equal((await a.call('GET', `/teams/${other.id}`)).status, 200, 'the restricted parent is still there');

  assert.equal((await a.call('POST', `/players/${p.id}/score`, { by: 4 })).status, 200);
  assertError(await a.call('POST', `/players/${p.id}/score`, { by: -5 }), 409, 'goals cannot go below 0', 'below the floor');
  assertError(await a.call('POST', `/players/${p.id}/score`, { by: 7 }), 409, 'goals cannot go above 10', 'above the ceiling');
  assert.equal((await a.call('GET', `/players/${p.id}`)).body.goals, 4, 'a refused counter leaves the row unchanged');
  assert.equal((await a.call('POST', `/players/${p.id}/score`, { by: 6 })).body.goals, 10, 'the ceiling itself is allowed');

  assertError(await a.call('POST', '/players', playerBody('nope')), 400, 'teamId does not match an existing row in teams', 'a ref to a missing team');
  assertError(await a.call('POST', '/head-coaches', { name: 'x', teamId: 'nope' }), 400, 'teamId does not match an existing row in teams');
  assertError(await a.call('PATCH', `/players/${p.id}`, { teamId: 'nope' }), 400, 'teamId does not match an existing row in teams', 'PATCH a ref to a missing team');
});

// - [ ] A cascade ref's children go with their parent: after `DELETE /<parent path>/:id` answers 204,
//   `GET /<child path>/:childId` of each of its children answers 404.
test('a cascade ref\'s children go with their parent', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  const keep = await makeTeam(a);
  const kids = [await makePlayer(a, team.id), await makePlayer(a, team.id)];
  const other = await makePlayer(a, keep.id);
  const del = await a.call('DELETE', `/teams/${team.id}`);
  assert.equal(del.status, 204, del.text);
  for (const k of kids) assertError(await a.call('GET', `/players/${k.id}`), 404, 'Player not found', 'a child of the deleted team');
  assert.equal((await a.call('GET', `/players/${other.id}`)).status, 200, 'another team\'s player is untouched');
});

// - [ ] The database itself holds the rules, not only the router. Started with `SQLITE_PATH=<file>`, the app
//   creates its tables in that file: table `<path>` with `-` as `_`, columns `id` (text primary key) and
//   `created_at`, then each field and ref in snake case. With the app stopped, raw SQL on that file through Python's
//   `sqlite3` with `PRAGMA foreign_keys = ON` is refused with `sqlite3.IntegrityError` for: an `INSERT` repeating a
//   `unique` column's value; an `INSERT` whose ref column names no parent `id`; a `DELETE` of a parent that a
//   `restrict` ref's child row still names; an `INSERT` with a value below `min` or above `max` (constraint
//   `<table>_<column>_min` / `_max`). A `DELETE` of a parent removes the rows of its `cascade` children.
const DB_SCRIPT = String.raw`
import json, sqlite3, sys, uuid
args = json.load(sys.stdin)
c = sqlite3.connect(args["file"], timeout=30, isolation_level=None)
c.execute("PRAGMA foreign_keys = ON")
out = {"tables": sorted(r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type = 'table'"))}
if not all(t in out["tables"] for t in ["teams", "players", "head_coaches", "notes", "tags"]):
    print(json.dumps(out))
    sys.exit(0)
out["columns"] = {t: [[r[1], r[2], r[5]] for r in c.execute("PRAGMA table_info(%s)" % t)] for t in ["teams", "players", "head_coaches", "notes", "tags"]}
def attempt(sql, params=()):
    try:
        c.execute(sql, params)
        return None
    except sqlite3.IntegrityError as e:
        return "IntegrityError: " + str(e)
    except Exception as e:
        return type(e).__name__ + ": " + str(e)
PLAYER = "INSERT INTO players (id, created_at, name, email, nickname, born, position, age, rating, active, goals, team_id) VALUES (?, ?, ?, ?, NULL, NULL, NULL, ?, ?, 1, 0, ?)"
def player(email, age, team, rating=5):
    return (str(uuid.uuid4()), "2031-01-01T00:00:00.000Z", "raw", email, age, rating, team)
TEAM = "INSERT INTO teams (id, created_at, name, code, founded) VALUES (?, ?, ?, 'c', NULL)"
out["control_player"] = attempt(PLAYER, player("raw-ok@example.com", 30, args["team"]))
out["control_team"] = attempt(TEAM, (str(uuid.uuid4()), "2031-01-01T00:00:00.000Z", "a fresh raw name"))
out["unique"] = attempt(TEAM, (str(uuid.uuid4()), "2031-01-01T00:00:00.000Z", args["teamName"]))
out["unique_email"] = attempt(PLAYER, player(args["email"], 30, args["team"]))
out["foreign_key"] = attempt(PLAYER, player("raw-fk@example.com", 30, "no-such-team"))
out["restrict"] = attempt("DELETE FROM teams WHERE id = ?", (args["restricted"],))
out["below_min"] = attempt(PLAYER, player("raw-min@example.com", 9, args["team"]))
out["above_max"] = attempt(PLAYER, player("raw-max@example.com", 100, args["team"]))
out["rating_above_max"] = attempt(PLAYER, player("raw-rmax@example.com", 30, args["team"], 10.5))
before = c.execute("SELECT count(*) FROM players WHERE team_id = ?", (args["cascaded"],)).fetchone()[0]
c.execute("DELETE FROM teams WHERE id = ?", (args["cascaded"],))
after = c.execute("SELECT count(*) FROM players WHERE team_id = ?", (args["cascaded"],)).fetchone()[0]
out["cascade_counts"] = [before, after]
print(json.dumps(out))
`;

test('the database itself holds the rules: SQLITE_PATH tables, columns and constraints refuse raw SQL', LONG, async () => {
  const file = join(tempDir('pb-sqlite-'), 'app.db');
  const a = await freshApp({ SQLITE_PATH: file });
  let team, restricted, cascaded, player;
  try {
    team = await makeTeam(a);
    player = await makePlayer(a, team.id);
    restricted = await makeTeam(a);
    assert.equal((await a.call('POST', '/head-coaches', { name: 'Coach', teamId: restricted.id })).status, 201);
    cascaded = await makeTeam(a);
    await makePlayer(a, cascaded.id);
    await makePlayer(a, cascaded.id);
  } finally { await a.stop(); }

  const r = python(DB_SCRIPT, { file, team: team.id, teamName: team.name, email: player.email, restricted: restricted.id, cascaded: cascaded.id });
  for (const t of ['teams', 'players', 'head_coaches', 'notes', 'tags']) assert.ok(r.tables.includes(t), `table ${t} should exist; got ${r.tables.join(', ')}`);
  const names = (t) => r.columns[t].map(([n]) => n);
  assert.deepEqual(names('teams'), ['id', 'created_at', 'name', 'code', 'founded']);
  assert.deepEqual(names('players'), ['id', 'created_at', 'name', 'email', 'nickname', 'born', 'position', 'age', 'rating', 'active', 'goals', 'team_id']);
  assert.deepEqual(names('head_coaches'), ['id', 'created_at', 'name', 'team_id']);
  assert.deepEqual(names('notes'), ['id', 'created_at', 'text']);
  for (const t of Object.keys(r.columns)) {
    const [, type, pk] = r.columns[t][0];
    assert.match(type, /CHAR|CLOB|TEXT/i, `${t}.id should be text; got ${type}`);
    assert.equal(pk, 1, `${t}.id should be the primary key`);
  }
  assert.equal(r.control_player, null, `a valid raw player insert should be accepted (the column list is right); got ${r.control_player}`);
  assert.equal(r.control_team, null, `a valid raw team insert should be accepted; got ${r.control_team}`);
  for (const k of ['unique', 'unique_email', 'foreign_key', 'restrict', 'below_min', 'above_max', 'rating_above_max']) {
    assert.match(r[k] ?? 'accepted', /^IntegrityError: /, `${k}: the database should refuse it with sqlite3.IntegrityError; got ${r[k] ?? 'accepted'}`);
  }
  assert.ok(r.below_min.includes('players_age_min'), `the min check should be the constraint players_age_min; got ${r.below_min}`);
  assert.ok(r.above_max.includes('players_age_max'), `the max check should be the constraint players_age_max; got ${r.above_max}`);
  assert.ok(r.rating_above_max.includes('players_rating_max'), `got ${r.rating_above_max}`);
  assert.deepEqual(r.cascade_counts, [2, 0], 'a DELETE of the parent should remove its cascade children');
});

// - [ ] No response body ever holds a stack trace, SQL or a driver message; anything unexpected is
//   `500 {"error": "internal error"}` and is logged.
const LEAKS = /Traceback|File "|sqlalchemy|sqlite|SELECT |INSERT |UPDATE |DELETE FROM|pydantic|IntegrityError|OperationalError|errors\.pydantic\.dev|\bline \d+/i;

test('anything unexpected is 500 {"error": "internal error"}, logged, with no stack trace, SQL or driver message', LONG, async () => {
  const file = join(tempDir('pb-sqlite-'), 'app.db');
  const a = await freshApp({ SQLITE_PATH: file });
  try {
    assert.equal((await a.call('POST', '/tags', { label: 'before' })).status, 201);
    const logBefore = a.log().length;
    // The table vanishes under the running app: a failure nothing in the app expects.
    python(`import json, sqlite3, sys\nargs = json.load(sys.stdin)\nc = sqlite3.connect(args["file"], timeout=30, isolation_level=None)\nc.execute("DROP TABLE tags")\nprint("{}")`, { file });
    for (const [method, path, body] of [['GET', '/tags'], ['POST', '/tags', { label: 'after' }]]) {
      const r = await a.call(method, path, body);
      assertError(r, 500, 'internal error', `${method} /tags with its table gone`);
    }
    await new Promise((res) => setTimeout(res, 500));
    assert.ok(a.log().length > logBefore && a.log().slice(logBefore).trim() !== '', 'the unexpected error should be logged');
  } finally { await a.stop(); }
});

test('no error body holds a stack trace, SQL or a driver message', LONG, async () => {
  const a = await app();
  const team = await makeTeam(a);
  const p = await makePlayer(a, team.id);
  const answers = [
    await a.call('POST', '/teams', { name: team.name, code: 'c' }),
    await a.call('POST', '/players', playerBody('nope')),
    await a.call('POST', '/players', { name: 1, email: 2, age: 'x', teamId: 3 }),
    await a.call('PATCH', `/players/${p.id}`, { age: 1e300 }),
    await a.call('POST', `/players/${p.id}/score`, { by: 99999999999 }),
    await a.send('POST', '/teams', '{"name": '),
    await a.send('POST', '/teams', '[[[['),
    await a.raw('GET', '/teams/%ZZ'),
    await a.raw('GET', '/teams/%00'),
  ];
  for (const r of answers) {
    assert.ok(r.status >= 400 && r.status < 500, `a bad request should be a 4xx; got ${r.status} ${r.text}`);
    assert.ok(r.body && typeof r.body.error === 'string', `a JSON error body; got ${r.text}`);
    assert.deepEqual(Object.keys(r.body), ['error'], `the error body should hold only "error"; got ${r.text}`);
    assert.doesNotMatch(r.text, LEAKS, `an error body should not hold a stack trace, SQL or a driver message; got ${r.text}`);
  }
});
