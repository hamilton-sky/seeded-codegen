// Story 5: The database builds itself and enforces the rules
// Generates fixtures/kitchen.spec.json. Needs network: the CLI runs `npm install`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  KITCHEN_SPEC, LONG, assertError, freshApp, generatedApp, listFiles, makeTeam, migrations, readJson, run, sharedApp, startApp, tempDir, uniq,
} from './helpers.mjs';

after(async () => { try { (await sharedApp()).stop(); } catch {} });

// - [ ] The generated app holds the migration SQL under `drizzle/` (written by drizzle-kit from the drizzle
//       tables), with a `UNIQUE` constraint for each `unique` field and a `FOREIGN KEY ... ON DELETE RESTRICT`
//       or `ON DELETE CASCADE` for each ref.
test('the app holds migration SQL under drizzle/ with UNIQUE per unique field and a FOREIGN KEY per ref', LONG, async () => {
  const { dir } = await generatedApp(KITCHEN_SPEC);
  const { files, sql } = migrations(dir);
  assert.ok(files.length >= 1, 'drizzle/ should hold at least one .sql migration');
  assert.ok(existsSync(join(dir, 'drizzle', 'meta')), 'drizzle/ should hold drizzle-kit\'s meta folder');
  assert.match(sql, /UNIQUE[^;\n]*\(\s*"name"\s*\)/i, 'a UNIQUE constraint for Team.name');
  assert.match(sql, /UNIQUE[^;\n]*\(\s*"email"\s*\)/i, 'a UNIQUE constraint for Player.email');
  const fks = sql.match(/FOREIGN KEY[^;]*?ON DELETE (RESTRICT|CASCADE)/gi) ?? [];
  assert.equal(fks.length, 2, `one FOREIGN KEY per ref (2 refs); found:\n${fks.join('\n')}`);
  assert.equal(fks.filter((f) => /ON DELETE CASCADE/i.test(f)).length, 1, 'Player.teamId is ON DELETE CASCADE');
  assert.equal(fks.filter((f) => /ON DELETE RESTRICT/i.test(f)).length, 1, 'HeadCoach.teamId is ON DELETE RESTRICT');
});

// - [ ] On start the app applies the migrations to an embedded PGlite database before it listens; no external
//       database or hand-written SQL is needed. With `PGLITE_DATA_DIR` set the data lives in that folder;
//       unset, the database is in memory and starts empty.
test('on start the app applies the migrations to PGlite before it listens', LONG, async () => {
  const app = await freshApp();
  try {
    // The very first request after the app answers already finds every table.
    for (const path of ['/teams', '/players', '/head-coaches', '/tags']) {
      const r = await app.call('GET', path);
      assert.equal(r.status, 200, `GET ${path} right after start: ${r.text}`);
      assert.deepEqual(r.body, []);
    }
    assert.deepEqual((await app.call('GET', '/notes')).body, { items: [], total: 0 });
    const pkg = readJson(join((await generatedApp()).dir, 'package.json'));
    assert.equal(pkg.dependencies?.['@electric-sql/pglite'], '0.6.1', 'the app depends on PGlite 0.6.1');
  } finally { app.stop(); }
});

test('with PGLITE_DATA_DIR unset the database is in memory and starts empty', LONG, async () => {
  const first = await freshApp(KITCHEN_SPEC, { env: { PGLITE_DATA_DIR: undefined } });
  let team;
  try { team = await makeTeam(first); } finally { first.stop(); }
  const second = await freshApp(KITCHEN_SPEC, { env: { PGLITE_DATA_DIR: undefined } });
  try {
    assertError(await second.call('GET', `/teams/${team.id}`), 404, 'a row from the previous run');
    assert.deepEqual((await second.call('GET', '/teams')).body, []);
  } finally { second.stop(); }
});

test('with PGLITE_DATA_DIR set the data lives in that folder', LONG, async () => {
  const data = join(tempDir(), 'pgdata');
  const first = await freshApp(KITCHEN_SPEC, { env: { PGLITE_DATA_DIR: data } });
  let team;
  try { team = await makeTeam(first); } finally { first.stop(); }
  assert.ok(existsSync(data) && readdirSync(data).length > 0, 'the database files should be in PGLITE_DATA_DIR');
  await new Promise((r) => setTimeout(r, 500));
  const second = await freshApp(KITCHEN_SPEC, { env: { PGLITE_DATA_DIR: data } });
  try {
    const r = await second.call('GET', `/teams/${team.id}`);
    assert.equal(r.status, 200, `the row should survive a restart: ${r.text}`);
    assert.deepEqual(r.body, team);
  } finally { second.stop(); }
});

// - [ ] Two concurrent creates with the same unique value give exactly one 201 and one 409.
test('two concurrent creates with the same unique value give exactly one 201 and one 409', LONG, async () => {
  const app = await sharedApp();
  for (let i = 0; i < 5; i++) {
    const name = uniq('race');
    const rs = await Promise.all([
      app.call('POST', '/teams', { name, code: uniq('c') }),
      app.call('POST', '/teams', { name, code: uniq('c') }),
    ]);
    assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409], `round ${i}: ${rs.map((r) => r.text).join(' | ')}`);
    assertError(rs.find((r) => r.status === 409), 409, 'the losing create');
    assert.equal((await app.call('GET', '/teams')).body.filter((t) => t.name === name).length, 1);
  }
});

// - [ ] The app's `package.json` has a `db:generate` script that rewrites the migrations with drizzle-kit, and
//       running it again with no schema change adds no new migration file.
test('package.json has a db:generate script; running it with no schema change adds no migration file', LONG, async () => {
  const { dir } = await generatedApp(KITCHEN_SPEC);
  const pkg = readJson(join(dir, 'package.json'));
  assert.match(pkg.scripts?.['db:generate'] ?? '', /drizzle-kit generate/, 'scripts.db:generate should run drizzle-kit generate');
  const before = listFiles(join(dir, 'drizzle'));
  const r = await run('npm', ['run', 'db:generate'], { cwd: dir });
  assert.equal(r.status, 0, `npm run db:generate should pass:\n${r.stdout}${r.stderr}`);
  assert.deepEqual(migrations(dir).files, before.filter((f) => f.endsWith('.sql') && !f.includes('/')), 'no new migration file');
  assert.deepEqual(listFiles(join(dir, 'drizzle')), before, 'no new file under drizzle/');
});
