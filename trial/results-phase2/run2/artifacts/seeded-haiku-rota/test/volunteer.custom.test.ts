// Hand-written tests for Volunteer's hooks (beforeCreate, beforeDelete). seeded-codegen wrote this file once and never touches it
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

test('Volunteer: removing a volunteer gives back the spots they held', async () => {
  const v = await call('POST', '/volunteers', { fullName: 'Ana Lopez', phone: '+44 20 7946 0000', userName: 'ana' });
  assert.equal(v.status, 201);
  const s = await call('POST', '/shifts', { title: 'Saturday sort', startsAt: '2027-05-01T09:00:00Z', endsAt: '2027-05-01T13:00:00Z', cap: 2 });
  assert.equal(s.status, 201);
  assert.equal((await call('POST', '/signups', { shiftId: s.body.id, volunteerId: v.body.id })).status, 201);
  assert.equal((await call('GET', `/shifts/${s.body.id}`)).body.spotsLeft, 1);
  const gone = await call('DELETE', `/volunteers/${v.body.id}`);
  assert.equal(gone.status, 204);
  const after = await call('GET', `/shifts/${s.body.id}`);
  assert.equal(after.body.filled, 0);
  assert.equal(after.body.spotsLeft, 2);
});
