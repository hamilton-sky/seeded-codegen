import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createDb } from '../src/db/client.ts';
import { createApp } from '../src/server/app.ts';
import { organisationSchema, websiteSchema } from '../src/shared/organisations.ts';
import { isWholeCents, proposalSchema } from '../src/shared/proposals.ts';

const validProposal = {
  organisationId: 'x',
  title: 'Spring concert',
  summary: 'A'.repeat(200),
  amountRequested: 1000,
};

test('amounts are whole cents within 1000 to 250000 euros', () => {
  assert.equal(isWholeCents(12500.5), true);
  assert.equal(isWholeCents(1000.001), false);
  assert.equal(proposalSchema.safeParse({ ...validProposal, amountRequested: 999 }).success, false);
  assert.equal(proposalSchema.safeParse({ ...validProposal, amountRequested: 250001 }).success, false);
  assert.equal(proposalSchema.safeParse({ ...validProposal, amountRequested: 250000 }).success, true);
});

test('summaries need 200 characters and websites need http or https', () => {
  assert.equal(proposalSchema.safeParse({ ...validProposal, summary: 'short' }).success, false);
  assert.equal(websiteSchema.safeParse('https://example.org').success, true);
  assert.equal(websiteSchema.safeParse('ftp://example.org').success, false);
  assert.equal(organisationSchema.safeParse({ name: 'Mill', website: 'example.org' }).success, false);
});

let server: Server;
let base = '';
let closeDb: () => Promise<void> = async () => {};

before(async () => {
  const { db, client } = await createDb();
  server = createApp(db).listen(0);
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  closeDb = async () => {
    server.close();
    await client.close();
  };
});

after(async () => {
  await closeDb();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Reply = { status: number; body: any };

async function call(
  method: string,
  path: string,
  opts: { user?: string; role?: string; body?: unknown } = {},
): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (opts.user) headers['x-user-id'] = opts.user;
  if (opts.role) headers['x-user-role'] = opts.role;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base + path, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

test('the panel rules hold over HTTP', async () => {
  const harbour = await call('POST', '/organisations', { body: { name: 'Harbour Choir', website: 'https://harbour.example' } });
  assert.equal(harbour.status, 201);
  assert.equal((await call('POST', '/organisations', { body: { name: 'Harbour Choir' } })).status, 409);
  const mill = await call('POST', '/organisations', { body: { name: 'Mill Theatre' } });
  assert.equal(mill.status, 201);
  assert.equal((await call('POST', '/organisations', { body: { name: 'Bad', website: 'nope' } })).status, 400);

  const newReviewer = (userName: string, organisationId: string) =>
    call('POST', '/reviewers', { user: 'chair1', role: 'chair', body: { userName, fullName: userName, organisationId } });
  assert.equal((await newReviewer('rita', mill.body.id)).status, 201);
  assert.equal((await newReviewer('omar', mill.body.id)).status, 201);
  assert.equal((await newReviewer('lee', mill.body.id)).status, 201);
  assert.equal((await newReviewer('sam', harbour.body.id)).status, 201);
  assert.equal((await call('POST', '/reviewers', { user: 'ana', body: { userName: 'x', fullName: 'x', organisationId: mill.body.id } })).status, 403);

  assert.equal((await call('POST', '/proposals', { body: { ...validProposal, organisationId: harbour.body.id } })).status, 401);

  const created = await call('POST', '/proposals', {
    user: 'ana',
    body: { ...validProposal, organisationId: harbour.body.id, amountRequested: 12500.5, status: 'funded' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.status, 'draft');
  assert.equal(created.body.applicantId, 'ana');
  assert.equal(created.body.averageScore, null);
  const id = created.body.id;

  assert.equal((await call('POST', `/proposals/${id}/submit`, { user: 'bob' })).status, 403);
  assert.equal((await call('POST', `/proposals/${id}/submit`, { user: 'ana' })).status, 200);
  assert.equal((await call('POST', `/proposals/${id}/review`, { user: 'ana', role: 'reviewer' })).status, 403);
  assert.equal((await call('POST', `/proposals/${id}/review`, { user: 'chair1', role: 'chair' })).status, 200);
  assert.equal((await call('POST', `/proposals/${id}/review`, { user: 'chair1', role: 'chair' })).status, 409);

  const score = (user: string, s: number) =>
    call('POST', '/reviews', { user, body: { proposalId: id, score: s } });
  assert.equal((await score('zed', 9)).status, 403);
  assert.equal((await score('sam', 9)).status, 403);
  assert.equal((await score('rita', 8)).status, 201);
  assert.equal((await score('rita', 7)).status, 409);
  assert.equal((await score('omar', 6)).status, 201);
  assert.equal((await score('lee', 5)).status, 201);
  assert.equal((await score('lee', 5)).status, 409);
  const reviews = await call('GET', `/proposals/${id}/reviews`);
  assert.equal(reviews.status, 200);
  assert.equal(reviews.body.length, 3);
  const after3 = await call('GET', `/proposals/${id}`);
  assert.equal(after3.body.averageScore, 6.33);
  assert.equal(after3.body.reviewCount, 3);

  // Average 6.33 is below 7, so funding is refused.
  const refused = await call('POST', `/proposals/${id}/fund`, { user: 'chair1', role: 'chair' });
  assert.equal(refused.status, 409);
  const declined = await call('POST', `/proposals/${id}/decline`, { user: 'chair1', role: 'chair' });
  assert.equal(declined.status, 200);
  assert.equal(declined.body.status, 'declined');

  const search = await call('GET', '/proposals?q=CONCERT%20spring&status=declined&amountRequested.gte=12000');
  assert.equal(search.body.total, 1);
  assert.equal((await call('GET', `/proposals/nope/reviews`)).status, 404);
  assert.equal((await call('GET', '/proposals?averageScore.gte=7')).body.total, 0);
  assert.equal((await call('DELETE', `/organisations/${harbour.body.id}`, { user: 'chair1', role: 'chair' })).status, 409);
});
