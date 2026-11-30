// Happy path (spec.md § Happy path), steps 1 to 5 on examples/http/blog.spec.json.
// Step 6 (`npm run accept:backend`) is tested in story_6_prove_the_backend_against_the_trial_in_one_command.test.mjs.
// Needs network: the CLI runs `npm install`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { BLOG_SPEC, LONG, assertError, freePort, runCli, startApp, tempDir } from './helpers.mjs';

// 1. Agent runs `node dist/backend/build.js examples/http/blog.spec.json out/blog` → the CLI validates the
//    spec, renders the files, runs `npm install`, `drizzle-kit generate`, strict `tsc` and `node --test` →
//    prints `ok: 2 resources, strict tsc clean, generated tests passed -> .../out/blog`.
// 2. Person runs `PORT=4000 npm start` in `out/blog` → the app opens PGlite, applies `drizzle/*.sql`, listens.
// 3. `POST /authors {"name":"Ada"}` → 201 `{"id":"…","createdAt":"…","name":"Ada"}`.
// 4. `POST /posts {"authorId":"ghost","title":"T","body":"B"}` → 400 `{"error": "..."}` naming `authorId`
//    (the foreign key refused it: Postgres 23503).
// 5. `DELETE /authors/<id>` while a post exists → 409 `{"error": "..."}` (the restrict foreign key refused it:
//    Postgres 23001). Messages never contain SQL.
test('happy path: generate the blog, start it on PORT, create, refuse a ghost author, refuse a restricted delete', LONG, async () => {
  const dir = join(tempDir(), 'out', 'blog');
  const gen = await runCli([BLOG_SPEC, dir]);
  assert.equal(gen.status, 0, `step 1 should exit 0:\n${gen.stdout}${gen.stderr}`);
  assert.ok(gen.stdout.split('\n').includes(`ok: 2 resources, strict tsc clean, generated tests passed -> ${dir}`), `step 1 ok line; got:\n${gen.stdout}`);

  const port = await freePort();
  const app = await startApp(dir, { env: { PORT: String(port) } });
  try {
    const a = await app.call('POST', '/authors', { name: 'Ada' });
    assert.equal(a.status, 201, a.text);
    assert.deepEqual(Object.keys(a.body).sort(), ['createdAt', 'id', 'name']);
    assert.equal(a.body.name, 'Ada');
    assert.equal(typeof a.body.id, 'string');
    assert.equal(typeof a.body.createdAt, 'string');
    assert.ok(!Number.isNaN(Date.parse(a.body.createdAt)), 'createdAt is a date');

    const ghost = await app.call('POST', '/posts', { authorId: 'ghost', title: 'T', body: 'B' });
    assertError(ghost, 400, 'post with a ghost author');
    assert.match(ghost.body.error, /authorId/, 'the message names authorId');

    const p = await app.call('POST', '/posts', { authorId: a.body.id, title: 'T', body: 'B' });
    assert.equal(p.status, 201, p.text);
    const del = await app.call('DELETE', `/authors/${a.body.id}`);
    assertError(del, 409, 'delete an author with a post');

    const sqlish = /\b(insert\s+into|delete\s+from|select\b[\s\S]*\bfrom|update\b[\s\S]*\bset)\b|violates|"(authors|posts)"/i;
    assert.doesNotMatch(ghost.body.error, sqlish, 'messages never contain SQL');
    assert.doesNotMatch(del.body.error, sqlish, 'messages never contain SQL');
  } finally { app.stop(); }
});
