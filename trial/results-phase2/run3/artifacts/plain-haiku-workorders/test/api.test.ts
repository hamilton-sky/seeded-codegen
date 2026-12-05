import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { openDatabase } from '../src/db/client.ts';
import { createApp } from '../src/server/app.ts';

let server: Server;
let base = '';

before(async () => {
  const { db } = await openDatabase();
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

type Who = { id: string; role?: string };

async function call(method: string, path: string, who?: Who, body?: unknown) {
  const headers: Record<string, string> = {};
  if (who) {
    headers['x-user-id'] = who.id;
    if (who.role) headers['x-user-role'] = who.role;
  }
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : undefined;
  return { status: res.status, json };
}

const ann: Who = { id: 'ann' };
const tom: Who = { id: 'tom', role: 'technician' };
const sam: Who = { id: 'sam', role: 'supervisor' };

test('locations: sign-in, floor range, unique names and openCount', async () => {
  assert.equal((await call('POST', '/locations', undefined, { name: 'Library', floor: 1 })).status, 401);
  assert.equal((await call('POST', '/locations', ann, { name: 'Library', floor: 50 })).status, 400);
  const created = await call('POST', '/locations', ann, { name: 'Library', floor: 1 });
  assert.equal(created.status, 201);
  assert.equal(created.json.openCount, 0);
  assert.equal((await call('POST', '/locations', ann, { name: 'Library', floor: 2 })).status, 409);
  assert.equal((await call('PATCH', `/locations/${created.json.id}`, ann, { floor: 3 })).status, 403);
  assert.equal((await call('GET', '/locations/nope')).status, 404);
});

test('work orders: numbering, due times, take and move rules', async () => {
  const loc = await call('POST', '/locations', ann, { name: 'Hall A', floor: 0 });
  const created = await call('POST', '/work-orders', ann, {
    locationId: loc.json.id,
    title: 'Leaking pipe',
    details: 'Water under the sink',
    priority: 'urgent',
    status: 'done',
    number: 'WO-99999',
  });
  assert.equal(created.status, 201);
  assert.match(created.json.number, /^WO-\d{5}$/);
  assert.equal(created.json.status, 'reported');
  assert.equal(created.json.reportedBy, 'ann');
  assert.equal(created.json.assigneeId, null);
  const reported = new Date(created.json.createdAt).getTime();
  assert.equal(new Date(created.json.dueBy).getTime() - reported, 4 * 60 * 60 * 1000);
  const id = created.json.id;

  assert.equal((await call('POST', `/work-orders/${id}/start`, tom)).status, 403);
  assert.equal((await call('POST', `/work-orders/${id}/take`, ann)).status, 403);
  const taken = await call('POST', `/work-orders/${id}/take`, tom);
  assert.equal(taken.status, 200);
  assert.equal(taken.json.assigneeId, 'tom');
  assert.equal(taken.json.status, 'assigned');

  assert.equal((await call('POST', `/work-orders/${id}/start`, { id: 'joe', role: 'technician' })).status, 403);
  assert.equal((await call('PATCH', `/work-orders/${id}`, ann, { title: 'Leaking pipe badly' })).status, 200);
  assert.equal((await call('PATCH', `/work-orders/${id}`, ann, { priority: 'low' })).status, 403);
  const raised = await call('PATCH', `/work-orders/${id}`, sam, { priority: 'low' });
  assert.equal(raised.status, 200);
  assert.equal(new Date(raised.json.dueBy).getTime() - reported, 240 * 60 * 60 * 1000);

  assert.equal((await call('POST', `/work-orders/${id}/cancel`, ann)).status, 403);
  assert.equal((await call('POST', `/work-orders/${id}/finish`, tom)).status, 409);
  assert.equal((await call('POST', `/work-orders/${id}/start`, tom)).json.status, 'in-progress');
  assert.equal((await call('PATCH', `/work-orders/${id}`, ann, { title: 'Too late now' })).status, 409);
  assert.equal((await call('POST', `/work-orders/${id}/hold`, tom)).json.status, 'on-hold');
  assert.equal((await call('POST', `/work-orders/${id}/resume`, tom)).json.status, 'in-progress');
  const done = await call('POST', `/work-orders/${id}/finish`, tom);
  assert.equal(done.json.status, 'done');
  assert.notEqual(done.json.closedAt, null);
  assert.equal((await call('POST', `/work-orders/${id}/cancel`, sam)).status, 409);
});

test('comments: open orders only, and only the author or a supervisor may remove one', async () => {
  const loc = await call('POST', '/locations', ann, { name: 'Hall B', floor: 2 });
  const wo = await call('POST', '/work-orders', ann, { locationId: loc.json.id, title: 'Broken lock' });
  const comment = await call('POST', '/comments', tom, { workOrderId: wo.json.id, body: 'On it soon' });
  assert.equal(comment.status, 201);
  assert.equal(comment.json.authorId, 'tom');
  const list = await call('GET', `/work-orders/${wo.json.id}/comments`);
  assert.equal(list.json.total, 1);
  assert.equal((await call('GET', '/work-orders/nope/comments')).status, 404);
  assert.equal((await call('DELETE', `/comments/${comment.json.id}`, ann)).status, 403);
  assert.equal((await call('DELETE', `/comments/${comment.json.id}`, sam)).status, 204);
  assert.equal((await call('POST', `/work-orders/${wo.json.id}/cancel`, ann)).status, 200);
  assert.equal((await call('POST', '/comments', ann, { workOrderId: wo.json.id, body: 'hello' })).status, 409);
});

test('files: photos must be images and attach to work orders', async () => {
  const text = new FormData();
  text.append('file', new Blob(['hello'], { type: 'text/plain' }), 'note.txt');
  const bad = await fetch(`${base}/files`, { method: 'POST', headers: { 'x-user-id': 'ann' }, body: text });
  assert.equal(bad.status, 400);

  const image = new FormData();
  image.append('file', new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), 'leak.png');
  const up = await fetch(`${base}/files`, { method: 'POST', headers: { 'x-user-id': 'ann' }, body: image });
  assert.equal(up.status, 201);
  const { id: photo } = (await up.json()) as { id: string };

  const loc = await call('POST', '/locations', ann, { name: 'Hall C', floor: 3 });
  const wo = await call('POST', '/work-orders', ann, { locationId: loc.json.id, title: 'Cracked window', photo });
  assert.equal(wo.status, 201);
  assert.equal(wo.json.photo, photo);
  assert.equal((await call('POST', '/work-orders', ann, { locationId: loc.json.id, title: 'Cracked window', photo: 'nope' })).status, 400);
});

test('work orders: search, filters, paging and due-time ordering', async () => {
  const loc = await call('POST', '/locations', ann, { name: 'Hall D', floor: 4 });
  await call('POST', '/work-orders', ann, { locationId: loc.json.id, title: 'Flickering corridor light', priority: 'low' });
  await call('POST', '/work-orders', ann, { locationId: loc.json.id, title: 'Jammed door', details: 'The corridor door sticks', priority: 'urgent' });

  const search = await call('GET', `/work-orders?q=${encodeURIComponent('corridor')}&locationId=${loc.json.id}`);
  assert.equal(search.json.total, 2);
  const urgent = await call('GET', `/work-orders?priority=urgent&locationId=${loc.json.id}`);
  assert.equal(urgent.json.total, 1);
  const paged = await call('GET', `/work-orders?locationId=${loc.json.id}&limit=1&offset=1`);
  assert.equal(paged.json.items.length, 1);
  assert.equal(paged.json.total, 2);
  const soonest = await call('GET', `/work-orders?locationId=${loc.json.id}`);
  const dues = soonest.json.items.map((w: { dueBy: string }) => new Date(w.dueBy).getTime());
  assert.deepEqual([...dues].sort((a, b) => a - b), dues);
  assert.equal((await call('GET', '/work-orders?assigneeId=me')).status, 401);
  assert.equal((await call('GET', '/work-orders?dueBy.gte=yesterday')).status, 400);
});
