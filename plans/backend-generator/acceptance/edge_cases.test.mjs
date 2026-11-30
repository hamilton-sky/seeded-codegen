// Edge cases (spec.md § Edge cases), one or more tests per row.
// Generates fixtures/kitchen.spec.json. Needs network: the CLI runs `npm install`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  KITCHEN_SPEC, LONG, assertError, freshApp, generatedApp, listFiles, makePlayer, makeTeam, migrations, playerBody, runCli, sharedApp, tempDir, uniq,
} from './helpers.mjs';

after(async () => { try { (await sharedApp()).stop(); } catch {} });

// | Body is not JSON | 400 `{"error"}` (not Express's HTML page) |
test('body is not JSON: 400 {"error"}, not an HTML page', LONG, async () => {
  const app = await sharedApp();
  for (const body of ['{"name":', 'not json', '{name: 1}']) {
    const r = await app.raw('POST', '/teams', { body, headers: { 'content-type': 'application/json' } });
    assertError(r, 400, `POST /teams with body ${JSON.stringify(body)}`);
    assert.match(r.contentType, /application\/json/, 'the answer is JSON');
    assert.doesNotMatch(r.text, /<html|<!DOCTYPE|<pre>/i, 'the answer is not an HTML page');
  }
});

// | Body is JSON but not an object (an array, `null`, a number) | 400 `{"error"}` |
test('body is JSON but not an object (an array, null, a number): 400 {"error"}', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  for (const body of ['[]', '[{"name":"x","code":"y"}]', 'null', '5', '"text"', 'true']) {
    assertError(await app.raw('POST', '/teams', { body, headers: { 'content-type': 'application/json' } }), 400, `POST body ${body}`);
    assertError(await app.raw('PATCH', `/teams/${team.id}`, { body, headers: { 'content-type': 'application/json' } }), 400, `PATCH body ${body}`);
  }
});

// | No body / no content-type on POST | treated as `{}`, so missing required fields give 400 |
test('no body / no content-type on POST is treated as {}: missing required fields give 400', LONG, async () => {
  const app = await sharedApp();
  assertError(await app.raw('POST', '/teams'), 400, 'POST /teams with no body');
  assertError(await app.raw('POST', '/teams', { headers: { 'content-type': 'application/json' } }), 400, 'POST /teams with content-type and no body');
  assertError(await app.raw('POST', '/players', { body: '' }), 400, 'POST /players with an empty body and no content-type');
  assertError(await app.raw('POST', '/tags'), 400, 'POST /tags with no body');
});

// | Unknown keys in the body | ignored (stripped by zod), as in v2 |
test('unknown keys in the body are ignored', LONG, async () => {
  const app = await sharedApp();
  const r = await app.call('POST', '/teams', { name: uniq('t'), code: uniq('c'), extra: 1, colour: 'red' });
  assert.equal(r.status, 201, r.text);
  assert.ok(!('extra' in r.body) && !('colour' in r.body), 'unknown keys are not stored');
  const g = await app.call('GET', `/teams/${r.body.id}`);
  assert.ok(!('extra' in g.body) && !('colour' in g.body));
  const p = await app.call('PATCH', `/teams/${r.body.id}`, { extra: 2 });
  assert.equal(p.status, 200, p.text);
  assert.ok(!('extra' in p.body));
});

// | Required string `"   "` | 400 |
test('required string "   " is 400', LONG, async () => {
  const app = await sharedApp();
  assertError(await app.call('POST', '/teams', { name: '   ', code: uniq('c') }), 400, 'blank name');
  assertError(await app.call('POST', '/tags', { label: ' \t ' }), 400, 'blank label');
  const team = await makeTeam(app);
  assertError(await app.call('PUT', `/teams/${team.id}`, { name: '   ' }), 400, 'PUT blank name');
});

// | Ref field naming a missing parent (Postgres 23503 on insert/update) | 400 |
test('ref field naming a missing parent is 400 on insert and update', LONG, async () => {
  const app = await sharedApp();
  const r = await app.call('POST', '/players', playerBody('ghost'));
  assertError(r, 400, 'insert with a missing parent');
  assert.match(r.body.error, /teamId/, 'the message names the ref field');
  const team = await makeTeam(app);
  const p = await makePlayer(app, team.id);
  assertError(await app.call('PATCH', `/players/${p.id}`, { teamId: 'ghost' }), 400, 'update with a missing parent');
  assertError(await app.call('POST', '/head-coaches', { name: 'C', teamId: 'ghost' }), 400, 'restrict ref with a missing parent');
  assert.equal((await app.call('GET', `/players/${p.id}`)).body.teamId, team.id);
});

// | Delete a parent with restrict children (Postgres 23001) | 409 |
test('delete a parent with restrict children is 409', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  assert.equal((await app.call('POST', '/head-coaches', { name: 'C', teamId: team.id })).status, 201);
  const r = await app.call('DELETE', `/teams/${team.id}`);
  assertError(r, 409, 'delete with a restrict child');
  assert.doesNotMatch(r.body.error, /\b(delete from|insert into|select\b.*\bfrom|update\b.*\bset)\b|violates|"teams"/i, 'messages never contain SQL');
});

// | Duplicate unique value (Postgres 23505) | 409, also under concurrent creates |
test('duplicate unique value is 409, also under concurrent creates', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const r = await app.call('POST', '/teams', { name: team.name, code: uniq('c') });
  assertError(r, 409, 'duplicate name');
  assert.doesNotMatch(r.body.error, /insert into|violates|duplicate key/i, 'messages never contain SQL');
  const email = `${uniq('dup')}@example.com`;
  const rs = await Promise.all(Array.from({ length: 6 }, () => app.call('POST', '/players', playerBody(team.id, { email }))));
  const statuses = rs.map((x) => x.status).sort();
  assert.deepEqual(statuses, [201, 409, 409, 409, 409, 409], rs.map((x) => x.text).join(' | '));
});

// | A check constraint fails (Postgres 23514; only reachable if validation were bypassed) | 400 |
// Not tested from outside: the spec says it is only reachable if validation were bypassed.

// | Counter result past floor/ceiling | 409, value unchanged (one conditional `UPDATE`) |
test('counter result past floor/ceiling is 409 and the value is unchanged, also under concurrent adjusts', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  const p = await makePlayer(app, team.id, { goals: 5 });
  assertError(await app.call('POST', `/players/${p.id}/score`, { by: 6 }), 409, 'past the ceiling');
  assertError(await app.call('POST', `/players/${p.id}/score`, { by: -6 }), 409, 'past the floor');
  assert.equal((await app.call('GET', `/players/${p.id}`)).body.goals, 5);
  const rs = await Promise.all(Array.from({ length: 10 }, () => app.call('POST', `/players/${p.id}/score`, { by: 1 })));
  assert.equal(rs.filter((x) => x.status === 200).length, 5, 'only 5 of 10 concurrent +1 fit under the ceiling of 10');
  assert.equal(rs.filter((x) => x.status === 409).length, 5);
  assert.equal((await app.call('GET', `/players/${p.id}`)).body.goals, 10);
});

// | Unparseable filter value, e.g. `?published=yes` | 200 with no matching rows, as in v2 |
test('unparseable filter value is 200 with no matching rows', LONG, async () => {
  const app = await sharedApp();
  const team = await makeTeam(app);
  await makePlayer(app, team.id, { active: true });
  await makePlayer(app, team.id, { active: false });
  for (const q of ['active=yes', 'active=1', 'rating=abc', 'rating=']) {
    const r = await app.call('GET', `/players?${q}`);
    assert.equal(r.status, 200, `GET /players?${q}: ${r.text}`);
    assert.deepEqual(r.body, [], `GET /players?${q} matches no rows`);
  }
});

// | `limit=101` (max 100), `limit=-1`, `limit=abc`, `offset=1.5` | 400 |
test('limit=101 (max 100), limit=-1, limit=abc, offset=1.5 are 400', LONG, async () => {
  const app = await sharedApp();
  for (const q of ['limit=101', 'limit=-1', 'limit=abc', 'offset=1.5']) assertError(await app.call('GET', `/notes?${q}`), 400, `GET /notes?${q}`);
});

// | Unknown route, including `GET /` | 404 JSON |
test('unknown route, including GET /, is 404 JSON', LONG, async () => {
  const app = await sharedApp();
  for (const [m, p] of [['GET', '/'], ['GET', '/nothing'], ['PUT', '/notes/x'], ['GET', '/teams/x/y/z']]) {
    const r = await app.raw(m, p);
    assertError(r, 404, `${m} ${p}`);
    assert.match(r.contentType, /application\/json/);
  }
});

// | Rows created in the same millisecond | list order stays stable (tie broken by `id`) |
test('rows created in the same millisecond keep a stable list order', LONG, async () => {
  const app = await freshApp();
  try {
    await Promise.all(Array.from({ length: 30 }, (_, i) => app.call('POST', '/notes', { text: `same-${i}` })));
    const lists = [];
    for (let i = 0; i < 4; i++) lists.push((await app.call('GET', '/notes?limit=100')).body.items.map((x) => x.id));
    assert.equal(lists[0].length, 30);
    for (const l of lists.slice(1)) assert.deepEqual(l, lists[0], 'the order is the same every time');
    const pages = [];
    for (let off = 0; off < 30; off += 7) pages.push(...(await app.call('GET', `/notes?limit=7&offset=${off}`)).body.items.map((x) => x.id));
    assert.deepEqual(pages, lists[0], 'paging walks the same order with no row twice or missing');
  } finally { app.stop(); }
});

// | CLI run twice into the same folder, spec unchanged | no new migration file |
test('CLI run twice into the same folder with the spec unchanged adds no migration file', LONG, async () => {
  const dir = join(tempDir(), 'app');
  const first = await runCli([KITCHEN_SPEC, dir]);
  assert.equal(first.status, 0, `first run:\n${first.stdout}${first.stderr}`);
  const before = listFiles(join(dir, 'drizzle'));
  const second = await runCli([KITCHEN_SPEC, dir]);
  assert.equal(second.status, 0, `second run:\n${second.stdout}${second.stderr}`);
  assert.deepEqual(migrations(dir).files, before.filter((f) => f.endsWith('.sql') && !f.includes('/')));
  assert.deepEqual(listFiles(join(dir, 'drizzle')), before, 'no new file under drizzle/');
});

// | `npm install` fails (no network) | `GATE FAILED (npm install)`, exit 3 |
test('npm install fails (no network): GATE FAILED (npm install), exit 3', LONG, async () => {
  const env = {
    ...process.env,
    npm_config_registry: 'http://127.0.0.1:9/',
    npm_config_cache: tempDir('bg-empty-cache-'),
    npm_config_fetch_retries: '0',
    npm_config_fetch_timeout: '3000',
  };
  const r = await runCli([KITCHEN_SPEC, join(tempDir(), 'app')], { env });
  assert.equal(r.status, 3, `${r.stdout}${r.stderr}`);
  assert.ok(r.stderr.includes('GATE FAILED (npm install)'), r.stderr);
});

// | Unexpected error in a handler | 500 `{"error":"internal error"}`, details only in the server log |
// Not tested from outside: no input the spec names reaches an unexpected error.

