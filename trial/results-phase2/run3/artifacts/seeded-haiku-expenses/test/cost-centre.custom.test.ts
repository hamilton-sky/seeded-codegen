// Hand-written tests for CostCentre's hooks (beforeCreate, beforeUpdate). seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change
// (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { openDb, type Db } from '../src/db/client.ts';
import { createApp } from '../src/server/app.ts';

let db: Db;
let server: Server;
let base: string;

const finance = { 'x-user-id': 'fin-1', 'x-user-role': 'finance' };

before(async () => {
  db = await openDb();
  server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await db.$client.close();
});

beforeEach(async () => {
  await db.$client.exec('TRUNCATE "cost_centres" CASCADE');
});

/** Calls the app and reads the JSON answer. */
export async function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, {
    method,
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

test('CostCentre: the app starts with its hooks loaded', async () => {
  assert.equal((await call('GET', '/cost-centres')).status, 200);
});

test('CostCentre: a code must look like CC-104 on create', async () => {
  const bad = await call('POST', '/cost-centres', { code: 'cc-1', name: 'Travel', budget: 100 }, finance);
  assert.equal(bad.status, 400);
  assert.ok(typeof (bad.body as { error: string }).error === 'string');
  const list = await call('GET', '/cost-centres');
  assert.equal((list.body as unknown[]).length, 0);

  const good = await call('POST', '/cost-centres', { code: 'CC-104', name: 'Travel', budget: 100 }, finance);
  assert.equal(good.status, 201);
});

test('CostCentre: an update may not set a code that does not look like CC-104', async () => {
  const made = await call('POST', '/cost-centres', { code: 'CC-104', name: 'Travel', budget: 100 }, finance);
  assert.equal(made.status, 201);
  const id = (made.body as { id: string }).id;
  const r = await call('PATCH', `/cost-centres/${id}`, { code: 'CC104' }, finance);
  assert.equal(r.status, 400);
  const kept = await call('GET', `/cost-centres/${id}`);
  assert.equal((kept.body as { code: string }).code, 'CC-104');
});
