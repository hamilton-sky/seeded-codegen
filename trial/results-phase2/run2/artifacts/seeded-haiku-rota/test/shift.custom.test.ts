// Hand-written tests for Shift's hooks (beforeCreate, beforeUpdate) and its cancel effect. seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change
// (hookSets: filled, spotsLeft): pin here what your hooks do.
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
  await db.$client.exec('TRUNCATE "signups", "shifts", "volunteers" CASCADE');
});

const COORDINATOR = { 'x-user-id': 'coordinator-1', 'x-user-role': 'coordinator' };

/** Calls the app as a coordinator unless other headers are given, and reads the JSON answer. */
export async function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = COORDINATOR,
): Promise<{ status: number; body: any }> {
  const sent: Record<string, string> = body === undefined ? { ...headers } : { ...headers, 'content-type': 'application/json' };
  const r = await fetch(base + path, { method, headers: sent, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

function shiftBody(overrides: Record<string, unknown> = {}) {
  return { title: 'Saturday sort', startsAt: '2027-05-01T09:00:00Z', endsAt: '2027-05-01T13:00:00Z', cap: 4, ...overrides };
}

test('Shift: a new shift has every spot open', async () => {
  const r = await call('POST', '/shifts', shiftBody());
  assert.equal(r.status, 201);
  assert.equal(r.body.filled, 0);
  assert.equal(r.body.spotsLeft, 4);
});

test("Shift: a new shift can't start in the past", async () => {
  const r = await call('POST', '/shifts', shiftBody({ startsAt: '2020-01-01T09:00:00Z', endsAt: '2020-01-01T10:00:00Z' }));
  assert.equal(r.status, 400);
});

test('Shift: a shift longer than 12 hours is refused', async () => {
  const r = await call('POST', '/shifts', shiftBody({ endsAt: '2027-05-02T00:00:00Z' }));
  assert.equal(r.status, 400);
});

test('Shift: a shift must end after it starts', async () => {
  const r = await call('POST', '/shifts', shiftBody({ endsAt: '2027-05-01T09:00:00Z' }));
  assert.equal(r.status, 400);
});

test('Shift: raising the cap moves the spots left', async () => {
  const made = await call('POST', '/shifts', shiftBody());
  const r = await call('PATCH', `/shifts/${made.body.id}`, { cap: 6 });
  assert.equal(r.status, 200);
  assert.equal(r.body.spotsLeft, 6);
});

test("Shift: a cancelled shift can't be changed", async () => {
  const made = await call('POST', '/shifts', shiftBody());
  const cancelled = await call('POST', `/shifts/${made.body.id}/cancel`);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, 'cancelled');
  const r = await call('PATCH', `/shifts/${made.body.id}`, { title: 'Renamed' });
  assert.equal(r.status, 409);
});
