import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { openDatabase, type Db } from '../src/db/client.ts';
import { createApp } from '../src/server/app.ts';
import { lapseExpiredDrafts } from '../src/server/lapse.ts';
import type { PaymentEvent, Payments } from '../src/server/payments.ts';

type Who = { id: string; role?: string };

async function start() {
  const db: Db = await openDatabase();
  const sent: PaymentEvent[] = [];
  const payments: Payments = {
    notify: async (event) => {
      sent.push(event);
    },
  };
  const app = createApp({ db, payments });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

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
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  }

  return {
    db,
    call,
    sent,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

test('policy numbers are unique and only a manager may delete a policy', async () => {
  const t = await start();
  try {
    const p = await t.call('POST', '/policies', undefined, {
      number: 'CAR-1',
      holder: 'Ada',
      product: 'car',
      coverageLimit: 5000,
    });
    assert.equal(p.status, 201);
    const dup = await t.call('POST', '/policies', undefined, {
      number: 'CAR-1',
      holder: 'Bob',
      product: 'car',
      coverageLimit: 1,
    });
    assert.equal(dup.status, 409);
    assert.equal((await t.call('DELETE', `/policies/${p.body.id}`)).status, 401);
    assert.equal((await t.call('DELETE', `/policies/${p.body.id}`, { id: 'x', role: 'adjuster' })).status, 403);
    assert.equal((await t.call('DELETE', `/policies/${p.body.id}`, { id: 'm', role: 'manager' })).status, 204);
    assert.equal((await t.call('GET', `/policies/${p.body.id}`)).status, 404);
  } finally {
    await t.close();
  }
});

test('a claim moves from draft to paid by its rules, with items frozen once sent in', async () => {
  const t = await start();
  try {
    const policy = (
      await t.call('POST', '/policies', undefined, {
        number: 'H-1',
        holder: 'Cy',
        product: 'home',
        coverageLimit: 100000,
      })
    ).body;
    const customer: Who = { id: 'cy' };
    const created = await t.call('POST', '/claims', customer, {
      policyId: policy.id,
      summary: 'Burst pipe',
      cause: 'weather',
      incidentDate: '2026-11-01',
      fileBy: '2026-12-31',
      status: 'paid',
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.status, 'draft');
    const claimId: string = created.body.id;

    assert.equal((await t.call('POST', `/claims/${claimId}/submit`, customer)).status, 409, 'no items yet');

    const item = await t.call('POST', '/claim-items', customer, {
      claimId,
      description: 'Carpet',
      quantity: 2,
      unitPrice: 150.5,
    });
    assert.equal(item.status, 201);
    assert.equal(item.body.amount, 301);

    const sent = await t.call('POST', `/claims/${claimId}/submit`, customer);
    assert.equal(sent.status, 200);
    assert.equal(sent.body.status, 'submitted');
    assert.equal(sent.body.claimedTotal, 301);
    assert.equal(sent.body.itemCount, 1);

    const late = await t.call('POST', '/claim-items', customer, {
      claimId,
      description: 'Lamp',
      quantity: 1,
      unitPrice: 10,
    });
    assert.equal(late.status, 409, 'items are frozen once sent in');

    assert.equal((await t.call('POST', `/claims/${claimId}/review`, customer)).status, 403);
    const adjuster: Who = { id: 'ad', role: 'adjuster' };
    assert.equal((await t.call('POST', `/claims/${claimId}/review`, adjuster)).status, 200);
    assert.equal((await t.call('POST', `/claims/${claimId}/approve`, adjuster)).status, 409, 'no assessment yet');

    const wrongRole = await t.call('POST', '/assessments', { id: 'mg', role: 'manager' }, {
      claimId,
      recommendation: 'pay',
      amount: 301,
    });
    assert.equal(wrongRole.status, 403);
    const assessment = await t.call('POST', '/assessments', adjuster, {
      claimId,
      recommendation: 'pay',
      amount: 301,
    });
    assert.equal(assessment.status, 201);

    const approved = await t.call('POST', `/claims/${claimId}/approve`, adjuster);
    assert.equal(approved.body.status, 'approved');
    assert.equal(t.sent[0]?.event, 'claim.approved');

    assert.equal((await t.call('POST', `/claims/${claimId}/pay`, { id: 'mg', role: 'manager' })).status, 403);
    const paid = await t.call('POST', `/claims/${claimId}/pay`, { id: 'fin', role: 'finance' });
    assert.equal(paid.body.status, 'paid');
    assert.equal(t.sent[1]?.event, 'claim.paid');
  } finally {
    await t.close();
  }
});

test('drafts past their file-by date lapse, and withdrawn claims cannot be appealed', async () => {
  const t = await start();
  try {
    const policy = (
      await t.call('POST', '/policies', undefined, { number: 'T-1', holder: 'Dee', product: 'travel', coverageLimit: 900 })
    ).body;
    const dee: Who = { id: 'dee' };
    const old = await t.call('POST', '/claims', dee, {
      policyId: policy.id,
      summary: 'Lost bag',
      cause: 'theft',
      incidentDate: '2026-01-02',
      fileBy: '2026-01-31',
    });
    await lapseExpiredDrafts(t.db, '2026-12-03');
    assert.equal((await t.call('GET', `/claims/${old.body.id}`)).body.status, 'lapsed');

    const fresh = await t.call('POST', '/claims', dee, {
      policyId: policy.id,
      summary: 'Lost bag again',
      cause: 'other',
      incidentDate: '2026-11-20',
    });
    assert.equal((await t.call('POST', `/claims/${fresh.body.id}/withdraw`, dee)).body.status, 'withdrawn');
    assert.equal((await t.call('POST', `/claims/${fresh.body.id}/appeal`, dee)).status, 409);

    const page = await t.call('GET', '/claims?limit=1&offset=0');
    assert.equal(page.body.total, 2);
    assert.equal(page.body.items.length, 1);
    assert.equal((await t.call('GET', '/claims?limit=0')).status, 400);
  } finally {
    await t.close();
  }
});
