// Hand-written tests for Signup's hooks (beforeCreate, afterCreate) and its cancel effect. seeded-codegen wrote this file once and never touches it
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

async function volunteer(userName: string): Promise<string> {
  const r = await call('POST', '/volunteers', { fullName: `Volunteer ${userName}`, phone: '+44 20 7946 0000', userName });
  assert.equal(r.status, 201);
  return r.body.id;
}

async function shift(startsAt: string, endsAt: string, cap = 4): Promise<string> {
  const r = await call('POST', '/shifts', { title: 'Saturday sort', startsAt, endsAt, cap });
  assert.equal(r.status, 201);
  return r.body.id;
}

async function signUp(shiftId: string, volunteerId: string) {
  return call('POST', '/signups', { shiftId, volunteerId });
}

test('Signup: a sign-up takes a spot and records who made it', async () => {
  const s = await shift('2027-05-01T09:00:00Z', '2027-05-01T13:00:00Z', 2);
  const v = await volunteer('ana');
  const r = await signUp(s, v);
  assert.equal(r.status, 201);
  assert.equal(r.body.signedUpBy, 'coordinator-1');
  const after = await call('GET', `/shifts/${s}`);
  assert.equal(after.body.filled, 1);
  assert.equal(after.body.spotsLeft, 1);
});

test('Signup: a volunteer may not be on the same shift twice', async () => {
  const s = await shift('2027-05-01T09:00:00Z', '2027-05-01T13:00:00Z');
  const v = await volunteer('ana');
  assert.equal((await signUp(s, v)).status, 201);
  assert.equal((await signUp(s, v)).status, 409);
});

test('Signup: a full shift refuses a sign-up', async () => {
  const s = await shift('2027-05-01T09:00:00Z', '2027-05-01T13:00:00Z', 1);
  assert.equal((await signUp(s, await volunteer('ana'))).status, 201);
  assert.equal((await signUp(s, await volunteer('ben'))).status, 409);
});

test('Signup: overlapping shifts are refused, back-to-back ones allowed', async () => {
  const a = await shift('2027-05-01T09:00:00Z', '2027-05-01T13:00:00Z');
  const b = await shift('2027-05-01T12:00:00Z', '2027-05-01T15:00:00Z');
  const c = await shift('2027-05-01T13:00:00Z', '2027-05-01T15:00:00Z');
  const v = await volunteer('ana');
  assert.equal((await signUp(a, v)).status, 201);
  assert.equal((await signUp(b, v)).status, 409);
  assert.equal((await signUp(c, v)).status, 201);
});

test('Signup: cancelling a sign-up frees the spot, and the volunteer may sign up again', async () => {
  const s = await shift('2027-05-01T09:00:00Z', '2027-05-01T13:00:00Z', 1);
  const v = await volunteer('ana');
  const first = await signUp(s, v);
  const cancelled = await call('POST', `/signups/${first.body.id}/cancel`);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, 'cancelled');
  assert.equal((await call('GET', `/shifts/${s}`)).body.spotsLeft, 1);
  assert.equal((await signUp(s, v)).status, 201);
});

test("Signup: a shift's cap can't drop below its sign-ups", async () => {
  const s = await shift('2027-05-01T09:00:00Z', '2027-05-01T13:00:00Z', 4);
  await signUp(s, await volunteer('ana'));
  await signUp(s, await volunteer('ben'));
  assert.equal((await call('PATCH', `/shifts/${s}`, { cap: 1 })).status, 409);
  const ok = await call('PATCH', `/shifts/${s}`, { cap: 2 });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.spotsLeft, 0);
});

test("Signup: a shift with sign-ups keeps its times", async () => {
  const s = await shift('2027-05-01T09:00:00Z', '2027-05-01T13:00:00Z');
  await signUp(s, await volunteer('ana'));
  const r = await call('PATCH', `/shifts/${s}`, { endsAt: '2027-05-01T14:00:00Z' });
  assert.equal(r.status, 409);
});

test('Signup: cancelling a shift cancels its sign-ups and frees their spots', async () => {
  const s = await shift('2027-05-01T09:00:00Z', '2027-05-01T13:00:00Z');
  const signed = await signUp(s, await volunteer('ana'));
  const r = await call('POST', `/shifts/${s}/cancel`);
  assert.equal(r.status, 200);
  assert.equal(r.body.filled, 0);
  assert.equal((await call('GET', `/signups/${signed.body.id}`)).body.status, 'cancelled');
});
