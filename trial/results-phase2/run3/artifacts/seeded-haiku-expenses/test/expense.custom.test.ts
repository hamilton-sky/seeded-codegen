// Hand-written tests for Expense's hooks (beforeCreate, beforeUpdate, beforeDelete) and its transition effects.
// seeded-codegen wrote this file once and never touches it again; the gate runs it (npm test). The generated tests in
// test/app.test.ts only assert what no hook can change (hookSets: approvedBy): pin here what your hooks do.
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
const manager = { 'x-user-id': 'mgr-1', 'x-user-role': 'manager' };
const ann = { 'x-user-id': 'ann' };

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
  await db.$client.exec('TRUNCATE "expenses", "cost_centres" CASCADE');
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

const today = () => new Date().toISOString().slice(0, 10);

async function centre(budget: number): Promise<string> {
  const r = await call('POST', '/cost-centres', { code: 'CC-104', name: 'Travel', budget }, finance);
  assert.equal(r.status, 201);
  return (r.body as { id: string }).id;
}

async function draft(costCentreId: string, amount = 20, spentOn = today()): Promise<string> {
  const r = await call('POST', '/expenses', { description: 'Train ticket', category: 'travel', amount, spentOn, costCentreId }, ann);
  assert.equal(r.status, 201);
  return (r.body as { id: string }).id;
}

test('Expense: the app starts with its hooks loaded', async () => {
  assert.equal((await call('GET', '/expenses')).status, 200);
});

test('Expense: a day in the future is refused', async () => {
  const ccId = await centre(100);
  const r = await call('POST', '/expenses', { description: 'Train ticket', category: 'travel', amount: 20, spentOn: '2999-01-01', costCentreId: ccId }, ann);
  assert.equal(r.status, 400);
});

test('Expense: only a draft can be changed or deleted', async () => {
  const ccId = await centre(100);
  const id = await draft(ccId);
  assert.equal((await call('PATCH', `/expenses/${id}`, { notes: 'taxi too' }, ann)).status, 200);
  assert.equal((await call('POST', `/expenses/${id}/submit`, undefined, ann)).status, 200);
  assert.equal((await call('PATCH', `/expenses/${id}`, { notes: 'late' }, ann)).status, 409);
  assert.equal((await call('DELETE', `/expenses/${id}`, undefined, ann)).status, 409);
});

test('Expense: an expense over 25 euros cannot be sent in without a receipt', async () => {
  const ccId = await centre(100);
  const id = await draft(ccId, 30);
  assert.equal((await call('POST', `/expenses/${id}/submit`, undefined, ann)).status, 409);
  const kept = await call('GET', `/expenses/${id}`, undefined, ann);
  assert.equal((kept.body as { status: string }).status, 'draft');
});

test('Expense: approving may not take the cost centre over budget', async () => {
  const ccId = await centre(30);
  const first = await draft(ccId, 20);
  const second = await draft(ccId, 20);
  assert.equal((await call('POST', `/expenses/${first}/submit`, undefined, ann)).status, 200);
  assert.equal((await call('POST', `/expenses/${second}/submit`, undefined, ann)).status, 200);
  assert.equal((await call('POST', `/expenses/${first}/approve`, undefined, manager)).status, 200);
  assert.equal((await call('POST', `/expenses/${second}/approve`, undefined, manager)).status, 409);
});

test('Expense: a rejected expense can be reopened, fixed and sent in again', async () => {
  const ccId = await centre(100);
  const id = await draft(ccId, 20);
  assert.equal((await call('POST', `/expenses/${id}/submit`, undefined, ann)).status, 200);
  assert.equal((await call('POST', `/expenses/${id}/reject`, undefined, manager)).status, 200);
  assert.equal((await call('POST', `/expenses/${id}/reopen`, undefined, ann)).status, 200);
  assert.equal((await call('POST', `/expenses/${id}/submit`, undefined, ann)).status, 200);
});
