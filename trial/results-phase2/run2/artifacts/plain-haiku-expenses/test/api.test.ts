import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { openDatabase } from '../src/db/client.ts';
import { createApp } from '../src/server/app.ts';

let server: Server;
let base: string;

const FINANCE = { 'x-user-id': 'fin', 'x-user-role': 'finance' };
const MANAGER = { 'x-user-id': 'mona', 'x-user-role': 'manager' };
const ALICE = { 'x-user-id': 'alice' };

async function call(method: string, path: string, headers: Record<string, string> = {}, body?: unknown) {
  const init: RequestInit = { method, headers: { ...headers } };
  if (body !== undefined) {
    (init.headers as Record<string, string>)['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await fetch(`${base}${path}`, init);
  const text = await res.text();
  const isJson = (res.headers.get('content-type') ?? '').includes('application/json');
  return { status: res.status, body: isJson && text ? JSON.parse(text) : undefined, text };
}

function pdfUpload(): FormData {
  const form = new FormData();
  form.append('file', new File([new Uint8Array([37, 80, 68, 70])], 'receipt.pdf', { type: 'application/pdf' }));
  return form;
}

before(async () => {
  const db = await openDatabase();
  const app = createApp(db);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const address = server.address() as AddressInfo;
  base = `http://127.0.0.1:${address.port}`;
});

after(() => {
  server.close();
});

test('the root redirects to the UI and unknown routes are JSON 404s', async () => {
  const res = await fetch(`${base}/`, { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/ui/');
  const missing = await call('GET', '/nope');
  assert.equal(missing.status, 404);
  assert.ok(missing.body.error);
});

test('cost centres: only finance writes them, codes are unique, and a centre with expenses is kept', async () => {
  const unnamed = await call('POST', '/cost-centres', ALICE, { code: 'CC-101', name: 'Dev', budget: 100 });
  assert.equal(unnamed.status, 403);
  const anon = await call('POST', '/cost-centres', {}, { code: 'CC-101', name: 'Dev', budget: 100 });
  assert.equal(anon.status, 401);
  const bad = await call('POST', '/cost-centres', FINANCE, { code: 'cc-101', name: 'Dev', budget: 100 });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.error);

  const created = await call('POST', '/cost-centres', FINANCE, { code: 'CC-104', name: 'Platform', budget: 100 });
  assert.equal(created.status, 201);
  assert.equal(created.body.approvedTotal, 0);
  const dup = await call('POST', '/cost-centres', FINANCE, { code: 'CC-104', name: 'Other', budget: 5 });
  assert.equal(dup.status, 409);

  const centreId = created.body.id as string;
  const got = await call('GET', `/cost-centres/${centreId}`);
  assert.equal(got.status, 200);
  assert.equal(got.body.code, 'CC-104');
  const unknown = await call('GET', '/cost-centres/nope');
  assert.equal(unknown.status, 404);
});

test('expenses move from draft to paid, with the budget and the receipt rules', async () => {
  const centre = await call('POST', '/cost-centres', FINANCE, { code: 'CC-200', name: 'Client', budget: 100 });
  const centreId = centre.body.id as string;

  // Bad input.
  const cents = await call('POST', '/expenses', ALICE, {
    costCentreId: centreId, description: 'Lunch', category: 'meals', amount: 12.345, spentOn: '2026-11-20',
  });
  assert.equal(cents.status, 400);
  const future = await call('POST', '/expenses', ALICE, {
    costCentreId: centreId, description: 'Lunch', category: 'meals', amount: 10, spentOn: '2999-01-01',
  });
  assert.equal(future.status, 400);
  const noCentre = await call('POST', '/expenses', ALICE, {
    costCentreId: 'nope', description: 'Lunch', category: 'meals', amount: 10, spentOn: '2026-11-20',
  });
  assert.equal(noCentre.status, 400);
  const anon = await call('POST', '/expenses', {}, {
    costCentreId: centreId, description: 'Lunch', category: 'meals', amount: 10, spentOn: '2026-11-20',
  });
  assert.equal(anon.status, 401);

  // A small expense, filed by alice; the server sets status and claimant.
  const small = await call('POST', '/expenses', ALICE, {
    costCentreId: centreId, description: 'Train to client', category: 'travel', amount: 12.5,
    spentOn: '2026-11-20', status: 'paid', claimantId: 'mallory',
  });
  assert.equal(small.status, 201);
  assert.equal(small.body.status, 'draft');
  assert.equal(small.body.claimantId, 'alice');
  assert.equal(small.body.approvedBy, null);
  const smallId = small.body.id as string;

  // Only the owner changes it.
  const notOwner = await call('PATCH', `/expenses/${smallId}`, MANAGER, { description: 'Hijacked' });
  assert.equal(notOwner.status, 403);
  const edited = await call('PATCH', `/expenses/${smallId}`, ALICE, { notes: 'Return leg too' });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.notes, 'Return leg too');

  // Submitting, approving, and paying it.
  const submitted = await call('POST', `/expenses/${smallId}/submit`, ALICE);
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.status, 'submitted');
  const ownApproval = await call('POST', `/expenses/${smallId}/approve`, MANAGER);
  assert.equal(ownApproval.status, 200, 'mona has no expense here, so she may approve');
  assert.equal(ownApproval.body.status, 'approved');
  assert.equal(ownApproval.body.approvedBy, 'mona');
  const paid = await call('POST', `/expenses/${smallId}/pay`, FINANCE);
  assert.equal(paid.status, 200);
  assert.equal(paid.body.status, 'paid');
  const frozen = await call('PATCH', `/expenses/${smallId}`, ALICE, { notes: 'late change' });
  assert.equal(frozen.status, 409);
  const frozenDelete = await call('DELETE', `/expenses/${smallId}`, ALICE);
  assert.equal(frozenDelete.status, 409);

  // Over 25 euros needs a receipt before it is sent in.
  const big = await call('POST', '/expenses', ALICE, {
    costCentreId: centreId, description: 'Hotel night', category: 'lodging', amount: 80, spentOn: '2026-11-21',
  });
  const bigId = big.body.id as string;
  const noReceipt = await call('POST', `/expenses/${bigId}/submit`, ALICE);
  assert.equal(noReceipt.status, 409);

  // A receipt that is not an image or PDF is refused; a PDF is accepted.
  const text = new FormData();
  text.append('file', new File(['hello'], 'notes.txt', { type: 'text/plain' }));
  const refused = await fetch(`${base}/files`, { method: 'POST', headers: ALICE, body: text });
  assert.equal(refused.status, 400);
  const upload = await fetch(`${base}/files`, { method: 'POST', headers: ALICE, body: pdfUpload() });
  assert.equal(upload.status, 201);
  const receipt = (await upload.json()) as { id: string; contentType: string };
  assert.equal(receipt.contentType, 'application/pdf');
  const fetched = await fetch(`${base}/files/${receipt.id}`);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.headers.get('content-type'), 'application/pdf');

  const withReceipt = await call('PATCH', `/expenses/${bigId}`, ALICE, { receipt: receipt.id });
  assert.equal(withReceipt.status, 200);
  assert.equal(withReceipt.body.receipt, receipt.id);
  const sent = await call('POST', `/expenses/${bigId}/submit`, ALICE);
  assert.equal(sent.status, 200);

  // Approving it would take the centre over its 100 euro budget (12.5 paid + 80 > 100 is fine, 12.5 + 80 + 10 is not).
  const overBudget = await call('POST', '/expenses', ALICE, {
    costCentreId: centreId, description: 'Conference', category: 'other', amount: 10.5, spentOn: '2026-11-22',
  });
  await call('POST', `/expenses/${overBudget.body.id}/submit`, ALICE);
  const approveBig = await call('POST', `/expenses/${bigId}/approve`, MANAGER);
  assert.equal(approveBig.status, 200);
  const refusedBudget = await call('POST', `/expenses/${overBudget.body.id}/approve`, MANAGER);
  assert.equal(refusedBudget.status, 409);

  const centreNow = await call('GET', `/cost-centres/${centreId}`);
  assert.equal(centreNow.body.approvedTotal, 92.5);
  const listed = await call('GET', `/cost-centres/${centreId}/expenses`);
  assert.equal(listed.status, 200);
  assert.equal(listed.body.length, 3);

  // Rejection goes back to the owner, who reopens it.
  const rejectable = await call('POST', '/expenses', ALICE, {
    costCentreId: centreId, description: 'Taxi home', category: 'travel', amount: 9, spentOn: '2026-11-23',
  });
  await call('POST', `/expenses/${rejectable.body.id}/submit`, ALICE);
  const selfReject = await call('POST', `/expenses/${rejectable.body.id}/reject`, ALICE);
  assert.equal(selfReject.status, 403);
  const rejected = await call('POST', `/expenses/${rejectable.body.id}/reject`, MANAGER);
  assert.equal(rejected.body.status, 'rejected');
  const reopened = await call('POST', `/expenses/${rejectable.body.id}/reopen`, ALICE);
  assert.equal(reopened.body.status, 'draft');

  // Cost centre with expenses cannot be removed.
  const removal = await call('DELETE', `/cost-centres/${centreId}`, FINANCE);
  assert.equal(removal.status, 409);
});

test('the expense list pages, filters and downloads', async () => {
  const centre = await call('POST', '/cost-centres', FINANCE, { code: 'CC-300', name: 'Filters', budget: 1000 });
  const centreId = centre.body.id as string;
  for (let i = 0; i < 3; i++) {
    await call('POST', '/expenses', { 'x-user-id': 'bob' }, {
      costCentreId: centreId, description: `Item ${i}`, category: 'meals', amount: 5 + i, spentOn: `2026-10-0${i + 1}`,
    });
  }
  const page = await call('GET', `/expenses?costCentreId=${centreId}&limit=2&offset=0`);
  assert.equal(page.body.total, 3);
  assert.equal(page.body.items.length, 2);
  const byAmount = await call('GET', `/expenses?costCentreId=${centreId}&amount.gte=6`);
  assert.equal(byAmount.body.total, 2);
  const byDay = await call('GET', `/expenses?costCentreId=${centreId}&spentOn.gte=2026-10-02&spentOn.lt=2026-10-03`);
  assert.equal(byDay.body.total, 1);
  const badStatus = await call('GET', '/expenses?status=lost');
  assert.equal(badStatus.status, 400);

  const anonCsv = await call('GET', '/expenses.csv', {});
  assert.equal(anonCsv.status, 401);
  const alicCsv = await call('GET', '/expenses.csv', ALICE);
  assert.equal(alicCsv.status, 403);
  const csv = await call('GET', `/expenses.csv?costCentreId=${centreId}`, FINANCE);
  assert.equal(csv.status, 200);
  const lines = csv.text.trim().split('\r\n');
  assert.match(lines[0], /description/);
  assert.match(lines[0], /claimantId/);
  assert.equal(lines.length, 4);
});
