import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { test } from 'node:test';
import { openDatabase } from '../src/db/client.ts';
import { createApp } from '../src/server/app.ts';

interface Started {
  base: string;
  stop: () => Promise<void>;
}

async function start(): Promise<Started> {
  const { db, client } = await openDatabase();
  const app = createApp(db);
  const server: Server = await new Promise((resolve) => {
    const listening: Server = app.listen(0, () => resolve(listening));
  });
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    base: `http://127.0.0.1:${port}`,
    stop: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await client.close();
    },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call(base: string, method: string, path: string, headers: Record<string, string> = {}, body?: unknown): Promise<{ status: number; data: any }> {
  const init: RequestInit = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.headers = { ...headers, 'content-type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const res = await fetch(base + path, init);
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : undefined };
}

const FINANCE = { 'x-user-id': 'fin', 'x-user-role': 'finance' };
const MANAGER = { 'x-user-id': 'mgr', 'x-user-role': 'manager' };
const ALICE = { 'x-user-id': 'alice' };

const centre = { code: 'CC-104', name: 'Consulting', budget: 100 };

test('cost centres: only finance writes, codes are unique, a used centre cannot go', async () => {
  const t = await start();
  try {
    assert.equal((await call(t.base, 'POST', '/cost-centres', {}, centre)).status, 401);
    assert.equal((await call(t.base, 'POST', '/cost-centres', MANAGER, centre)).status, 403);
    assert.equal((await call(t.base, 'POST', '/cost-centres', FINANCE, { ...centre, code: 'cc-104' })).status, 400);

    const created = await call(t.base, 'POST', '/cost-centres', FINANCE, centre);
    assert.equal(created.status, 201);
    const id: string = created.data.id;
    assert.equal(created.data.approvedTotal, 0);

    assert.equal((await call(t.base, 'POST', '/cost-centres', FINANCE, centre)).status, 409);

    const expense = await call(t.base, 'POST', '/expenses', ALICE, {
      costCentreId: id,
      description: 'Train to client',
      category: 'travel',
      amount: 12.5,
      spentOn: '2026-01-05',
    });
    assert.equal(expense.status, 201);
    assert.equal(expense.data.status, 'draft');
    assert.equal(expense.data.claimantId, 'alice');
    assert.equal(expense.data.approvedBy, null);

    assert.equal((await call(t.base, 'DELETE', `/cost-centres/${id}`, FINANCE)).status, 409);
    assert.equal((await call(t.base, 'GET', `/cost-centres/${id}/expenses`)).data.total, 1);
    assert.equal((await call(t.base, 'GET', '/cost-centres/nope/expenses')).status, 404);
  } finally {
    await t.stop();
  }
});

test('expenses: amounts, dates and ownership are checked', async () => {
  const t = await start();
  try {
    const c = await call(t.base, 'POST', '/cost-centres', FINANCE, centre);
    const base = { costCentreId: c.data.id, description: 'Lunch', category: 'meals', spentOn: '2026-01-05' };
    assert.equal((await call(t.base, 'POST', '/expenses', ALICE, { ...base, amount: 12.345 })).status, 400);
    assert.equal((await call(t.base, 'POST', '/expenses', ALICE, { ...base, amount: 5001 })).status, 400);
    assert.equal((await call(t.base, 'POST', '/expenses', ALICE, { ...base, amount: 9, spentOn: '2999-01-01' })).status, 400);
    assert.equal((await call(t.base, 'POST', '/expenses', ALICE, { ...base, amount: 9, costCentreId: 'nope' })).status, 400);

    const made = await call(t.base, 'POST', '/expenses', ALICE, { ...base, amount: 9, status: 'paid' });
    assert.equal(made.status, 201);
    assert.equal(made.data.status, 'draft');
    const id: string = made.data.id;

    assert.equal((await call(t.base, 'PATCH', `/expenses/${id}`, { 'x-user-id': 'bob' }, { amount: 8 })).status, 403);
    assert.equal((await call(t.base, 'PATCH', `/expenses/${id}`, ALICE, { amount: 8 })).data.amount, 8);
    assert.equal((await call(t.base, 'GET', '/expenses/nope')).status, 404);
  } finally {
    await t.stop();
  }
});

test('expense workflow: receipt rule, approval rules, budget and pay', async () => {
  const t = await start();
  try {
    const c = await call(t.base, 'POST', '/cost-centres', FINANCE, { ...centre, budget: 40 });
    const centreId: string = c.data.id;
    const base = { costCentreId: centreId, description: 'Hotel night', category: 'lodging', spentOn: '2026-01-05' };

    const big = await call(t.base, 'POST', '/expenses', ALICE, { ...base, amount: 30 });
    assert.equal((await call(t.base, 'POST', `/expenses/${big.data.id}/submit`, ALICE)).status, 409);

    const file = new FormData();
    file.append('file', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'hotel.pdf');
    const upload = await fetch(`${t.base}/files`, { method: 'POST', headers: ALICE, body: file });
    assert.equal(upload.status, 201);
    const receipt = (await upload.json()) as { id: string };

    const badFile = new FormData();
    badFile.append('file', new Blob(['hi'], { type: 'text/plain' }), 'note.txt');
    assert.equal((await fetch(`${t.base}/files`, { method: 'POST', headers: ALICE, body: badFile })).status, 400);

    assert.equal((await call(t.base, 'PATCH', `/expenses/${big.data.id}`, ALICE, { receipt: receipt.id })).status, 200);
    assert.equal((await call(t.base, 'POST', `/expenses/${big.data.id}/submit`, ALICE)).data.status, 'submitted');
    assert.equal((await call(t.base, 'POST', `/expenses/${big.data.id}/approve`, ALICE)).status, 403);

    const approved = await call(t.base, 'POST', `/expenses/${big.data.id}/approve`, MANAGER);
    assert.equal(approved.status, 200);
    assert.equal(approved.data.status, 'approved');
    assert.equal(approved.data.approvedBy, 'mgr');

    // A second 15 euro expense would take the 40 euro centre to 45.
    const second = await call(t.base, 'POST', '/expenses', ALICE, { ...base, amount: 15 });
    assert.equal((await call(t.base, 'POST', `/expenses/${second.data.id}/submit`, ALICE)).status, 200);
    assert.equal((await call(t.base, 'POST', `/expenses/${second.data.id}/approve`, MANAGER)).status, 409);
    assert.equal((await call(t.base, 'POST', `/expenses/${second.data.id}/reject`, MANAGER)).data.status, 'rejected');
    assert.equal((await call(t.base, 'POST', `/expenses/${second.data.id}/reopen`, ALICE)).data.status, 'draft');

    // A manager's own expense cannot be approved by that manager.
    const own = await call(t.base, 'POST', '/expenses', MANAGER, { ...base, amount: 5 });
    await call(t.base, 'POST', `/expenses/${own.data.id}/submit`, MANAGER);
    assert.equal((await call(t.base, 'POST', `/expenses/${own.data.id}/approve`, MANAGER)).status, 403);

    assert.equal((await call(t.base, 'POST', `/expenses/${big.data.id}/pay`, MANAGER)).status, 403);
    assert.equal((await call(t.base, 'POST', `/expenses/${big.data.id}/pay`, FINANCE)).data.status, 'paid');

    const centreAfter = await call(t.base, 'GET', `/cost-centres/${centreId}`);
    assert.equal(centreAfter.data.approvedTotal, 30);

    const csv = await fetch(`${t.base}/expenses.csv?status=paid`, { headers: MANAGER });
    assert.equal(csv.status, 200);
    assert.match(await csv.text(), /Hotel night/);
    assert.equal((await fetch(`${t.base}/expenses.csv`, { headers: ALICE })).status, 403);
    assert.equal((await fetch(`${t.base}/expenses.csv`)).status, 401);
  } finally {
    await t.stop();
  }
});
