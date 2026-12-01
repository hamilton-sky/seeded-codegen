// Story 2: Bespoke rules run in the generated server
// Needs network (the CLI runs `npm install`). The app comes from the shelf spec (helpers.mjs: Book with all
// five hooks, a counter `lend` and four actions) with fixtures/book.custom.ts placed in the empty output folder
// before the first generation. That custom file records every call; its `journal` action returns the record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  LONG, assertError, fixtureText, generate, out, shelfApp, shelfSpec, sharedApp, uniq,
} from './helpers.mjs';

const app = () => sharedApp('shelf', shelfApp);

async function makeBook(a, title = uniq('book'), copies = 3) {
  const r = await a.call('POST', '/books', { title, copies });
  assert.equal(r.status, 201, `creating a book should answer 201; got ${r.status} ${r.text}`);
  return r.body;
}

/** Everything the custom file recorded so far (read through the `journal` action on a fresh row). */
async function journal(a) {
  const reader = await makeBook(a, uniq('reader'));
  const r = await a.call('POST', `/books/${reader.id}/journal`, {});
  assert.equal(r.status, 200, `POST /books/:id/journal should answer 200; got ${r.status} ${r.text}`);
  assert.ok(Array.isArray(r.body?.journal), `the journal action should return the row with its journal; got ${r.text}`);
  return r.body.journal;
}
const entries = (j, hook, pred = () => true) => j.filter((e) => e.hook === hook && pred(e));

// - [ ] A resource with hooks or actions gets `src/server/<kebab>.custom.ts` imported by its router; the app's
//       strict `tsc` checks the custom file against the signatures in § Interfaces.
test('the router imports src/server/<kebab>.custom.ts: the hand-written file runs', LONG, async () => {
  const { dir } = await shelfApp();
  assert.equal(readFileSync(join(dir, 'src', 'server', 'book.custom.ts'), 'utf8'), fixtureText('book.custom.ts'), 'the custom file should be left as written');
  const a = await app();
  const b = await makeBook(a, 'zz-rewrite:dune');
  assert.equal(b.title, 'DUNE', 'the router should have called beforeCreate from book.custom.ts');
});

test('the app\'s strict tsc checks the custom file against the signatures: a wrong one fails the gate', LONG, async () => {
  const wrong = fixtureText('book.custom.ts').replace(
    /export async function beforeCreate\(input: any, _ctx: any\): Promise<any> \{/,
    'export async function beforeCreate(input: string, _ctx: unknown): Promise<number> {\n  if (input === "") return 1;',
  ).replace(/calls\.push\(\{ hook: "beforeCreate", input \}\);[\s\S]*?\n  return input;\n\}/, 'return 2;\n}');
  assert.notEqual(wrong, fixtureText('book.custom.ts'), 'test setup: the fixture should have been changed');
  const r = await generate(shelfSpec(), { files: { 'src/server/book.custom.ts': wrong }, expect: null });
  assert.equal(r.status, 3, `a custom file with the wrong beforeCreate signature should fail the gate (exit 3); got ${r.status}\n${out(r).slice(-3000)}`);
  assert.match(out(r), /GATE FAILED \(tsc\)/, 'the strict tsc step should be the one that fails');
});

// - [ ] `beforeCreate` runs before the insert with the parsed zod input; the row inserted is the input it
//       returns. `afterCreate` runs after the insert with the stored row; the response is the stored row.
test('beforeCreate gets the parsed input and its returned input is what gets inserted', LONG, async () => {
  const a = await app();
  const sent = `zz-rewrite:${uniq('t')}`;
  const r = await a.call('POST', '/books', { title: sent, copies: 2 });
  assert.equal(r.status, 201, r.text);
  const stored = (await a.call('GET', `/books/${r.body.id}`)).body;
  assert.equal(stored.title, sent.slice('zz-rewrite:'.length).toUpperCase(), 'the stored row should be the input beforeCreate returned');
  const e = entries(await journal(a), 'beforeCreate', (x) => x.input?.title === sent);
  assert.equal(e.length, 1, 'beforeCreate should run once with the input');
  assert.equal(e[0].input.copies, 2, 'beforeCreate should get the parsed input');
  assert.equal(e[0].input.id, undefined, 'beforeCreate should run before the insert (no id yet)');
});

test('afterCreate runs with the stored row, and the response is the stored row', LONG, async () => {
  const a = await app();
  const r = await a.call('POST', '/books', { title: `zz-rewrite:${uniq('a')}`, copies: 1 });
  assert.equal(r.status, 201, r.text);
  const stored = (await a.call('GET', `/books/${r.body.id}`)).body;
  assert.deepEqual(r.body, stored, 'the response should be the stored row');
  const e = entries(await journal(a), 'afterCreate', (x) => x.row?.id === r.body.id);
  assert.equal(e.length, 1, 'afterCreate should run once for the new row');
  assert.deepEqual(e[0].row, stored, 'afterCreate should get the stored row');
});

// - [ ] `beforeUpdate` runs on every PUT, PATCH and counter request whose body validated, before any write, with
//       the current row and the change. `afterUpdate` runs after a write with the stored row and the row before.
test('beforeUpdate runs on PATCH, PUT and counter requests with the current row and the change', LONG, async () => {
  const a = await app();
  const b = await makeBook(a, uniq('u'), 5);
  const patched = await a.call('PATCH', `/books/${b.id}`, { title: 'patched' });
  assert.equal(patched.status, 200, patched.text);
  const put = await a.call('PUT', `/books/${b.id}`, { title: 'replaced', copies: 7 });
  assert.equal(put.status, 200, put.text);
  const lent = await a.call('POST', `/books/${b.id}/lend`, { by: 2 });
  assert.equal(lent.status, 200, lent.text);
  const e = entries(await journal(a), 'beforeUpdate', (x) => x.row?.id === b.id);
  assert.equal(e.length, 3, `beforeUpdate should run once per PATCH, PUT and counter; got ${JSON.stringify(e)}`);
  assert.deepEqual(e[0].change, { op: 'update', input: { title: 'patched' } }, 'PATCH: the change');
  assert.equal(e[0].row.title, b.title, 'PATCH: beforeUpdate should see the row before the write');
  assert.equal(e[1].change.op, 'replace', 'PUT: the change op');
  assert.equal(e[1].change.input.title, 'replaced', 'PUT: the change input');
  assert.equal(e[1].row.title, 'patched', 'PUT: beforeUpdate should see the current row');
  assert.deepEqual(e[2].change, { op: 'counter', action: 'lend', delta: 2 }, 'counter: the change');
  assert.equal(e[2].row.copies, 7, 'counter: beforeUpdate should see the current row');
});

test('beforeUpdate does not run when the body does not validate', LONG, async () => {
  const a = await app();
  const b = await makeBook(a);
  assert.equal((await a.call('PATCH', `/books/${b.id}`, { title: 5 })).status, 400);
  assert.equal((await a.call('PUT', `/books/${b.id}`, { title: 'x' })).status, 400);
  assert.equal((await a.call('POST', `/books/${b.id}/lend`, { by: 'two' })).status, 400);
  const j = await journal(a);
  assert.equal(entries(j, 'beforeUpdate', (x) => x.row?.id === b.id).length, 0, 'beforeUpdate should not run for a body that failed validation');
  assert.ok(entries(j, 'afterCreate', (x) => x.row?.id === b.id).length === 1, 'the journal should hold this book\'s create');
});

test('afterUpdate runs after the write with the stored row and the row before', LONG, async () => {
  const a = await app();
  const b = await makeBook(a, uniq('au'), 1);
  const patched = await a.call('PATCH', `/books/${b.id}`, { title: 'after-patch' });
  const lent = await a.call('POST', `/books/${b.id}/lend`, { by: 4 });
  const e = entries(await journal(a), 'afterUpdate', (x) => x.row?.id === b.id);
  assert.equal(e.length, 2, `afterUpdate should run after the PATCH and after the counter; got ${JSON.stringify(e)}`);
  assert.deepEqual(e[0].row, patched.body, 'PATCH: afterUpdate should get the stored row');
  assert.deepEqual(e[0].before, b, 'PATCH: afterUpdate should get the row before');
  assert.deepEqual(e[1].row, lent.body, 'counter: afterUpdate should get the stored row');
  assert.equal(e[1].row.copies, 5);
  assert.equal(e[1].before.copies, 1);
});

// - [ ] `beforeDelete` runs with the current row before the delete; an unknown id is still 404.
test('beforeDelete runs with the current row before the delete', LONG, async () => {
  const a = await app();
  const b = await makeBook(a);
  assert.equal((await a.call('DELETE', `/books/${b.id}`)).status, 204);
  assert.equal((await a.call('GET', `/books/${b.id}`)).status, 404, 'the row should be gone');
  const e = entries(await journal(a), 'beforeDelete', (x) => x.row?.id === b.id);
  assert.equal(e.length, 1, 'beforeDelete should run once');
  assert.deepEqual(e[0].row, b, 'beforeDelete should get the current row');
});

test('DELETE of an unknown id is still 404 and beforeDelete is not called', LONG, async () => {
  const a = await app();
  const id = '00000000-0000-4000-8000-000000000000';
  const r = await a.call('DELETE', `/books/${id}`);
  assertError(r, 404, 'Book not found', 'DELETE of an unknown id');
  assert.equal(entries(await journal(a), 'beforeDelete', (x) => x.row?.id === id).length, 0);
});

// - [ ] A hook or handler that throws `HttpError(status, message)` makes the request answer that status with
//       `{"error": "<message>"}` and, for a before-hook, nothing is written. Any other thrown error answers
//       500 `{"error": "internal error"}`.
test('a before-hook throwing HttpError answers its status and message, and nothing is written', LONG, async () => {
  const a = await app();
  assertError(await a.call('POST', '/books', { title: 'zz-refuse-create' }), 409, 'beforeCreate refused zz-refuse-create', 'beforeCreate refusing');
  assert.ok(!(await a.call('GET', '/books')).body.some((b) => b.title === 'zz-refuse-create'), 'the refused create should not be stored');

  const locked = await makeBook(a, uniq('zz-locked'), 4);
  const msg = `beforeUpdate refused ${locked.title}`;
  assertError(await a.call('PATCH', `/books/${locked.id}`, { copies: 9 }), 409, msg, 'beforeUpdate refusing a PATCH');
  assertError(await a.call('PUT', `/books/${locked.id}`, { title: 'other', copies: 9 }), 409, msg, 'beforeUpdate refusing a PUT');
  assertError(await a.call('POST', `/books/${locked.id}/lend`, { by: 1 }), 409, msg, 'beforeUpdate refusing a counter');
  assert.deepEqual((await a.call('GET', `/books/${locked.id}`)).body, locked, 'the refused updates should write nothing');

  const kept = await makeBook(a, uniq('zz-keep'));
  assertError(await a.call('DELETE', `/books/${kept.id}`), 409, `beforeDelete refused ${kept.title}`, 'beforeDelete refusing');
  assert.equal((await a.call('GET', `/books/${kept.id}`)).status, 200, 'the refused delete should leave the row');
});

test('an action handler throwing HttpError answers its status and message', LONG, async () => {
  const a = await app();
  const b = await makeBook(a);
  assertError(await a.call('POST', `/books/${b.id}/fail-http`, {}), 422, `fail-http refused ${b.title}`, 'the fail-http action');
});

test('any other thrown error answers 500 {"error": "internal error"}', LONG, async () => {
  const a = await app();
  assertError(await a.call('POST', '/books', { title: 'zz-explode-create' }), 500, 'internal error', 'beforeCreate throwing an Error');
  const u = await makeBook(a, uniq('zz-explode-update'));
  assertError(await a.call('PATCH', `/books/${u.id}`, { copies: 1 }), 500, 'internal error', 'beforeUpdate throwing an Error');
  const d = await makeBook(a, uniq('zz-explode-delete'));
  assertError(await a.call('DELETE', `/books/${d.id}`), 500, 'internal error', 'beforeDelete throwing an Error');
  const b = await makeBook(a);
  assertError(await a.call('POST', `/books/${b.id}/fail-other`, {}), 500, 'internal error', 'an action throwing an Error');
});

// - [ ] `POST /<path>/:id/<action>` loads the row (404 `{"error": "<Name> not found"}` when it does not exist),
//       calls the action's handler with the row, the request body and the context, and answers 200 with the row
//       it returns.
test('POST /<path>/:id/<action> calls the handler with the row, the body and the context, and answers its row', LONG, async () => {
  const a = await app();
  const b = await makeBook(a);
  const r = await a.call('POST', `/books/${b.id}/echo`, { note: 'hello', n: 3 });
  assert.equal(r.status, 200, `the echo action should answer 200; got ${r.status} ${r.text}`);
  assert.deepEqual(r.body, { ...b, received: { note: 'hello', n: 3 }, hasDb: true }, 'the answer should be the row the handler returned');
});

test('an action on an unknown id answers 404 {"error": "<Name> not found"} and the handler is not called', LONG, async () => {
  const a = await app();
  const id = '00000000-0000-4000-8000-000000000001';
  assertError(await a.call('POST', `/books/${id}/echo`, {}), 404, 'Book not found', 'echo on an unknown id');
  assert.equal((await journal(a)).filter((e) => e.action === 'echo' && e.id === id).length, 0, 'the handler should not be called');
});
