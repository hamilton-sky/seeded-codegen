// Story 6: Room booking target.
//
// The rules the reference app is held to are spec.md § Interfaces, "The three targets' requests": the common rules and
// the booking rules. The reference app is built as accept-backend builds it: targets/booking/custom/ copied in, then
// node dist/backend/build.js with target.json's spec.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCEPT_BACKEND, ACCEPT_UI, BUILD_JS, MIN, REPO, STEPPER_MJS, dist, exclusive, existsSync, join, lines, mkdirSync,
  namedInBackticks, node, readJson, readdirSync, referenceApp, requestsOf, startServer, tail, tempDir, writeFileSync,
} from './helpers.mjs';
import { assertTargetFiles, assertRequestsName, assertStatusesNamed } from './targets.mjs';

const T = 'booking';

// - [ ] `targets/booking/` holds:
//       - `requests.md` (the rules in Interfaces, every name in backticks);
//       - `target.json` (`spec` is `targets/booking/spec.json`; `acceptance` is `trial/acceptance/06-booking.test.mjs`);
//       - `spec.json`, the reference spec with hooks and the `cancel` action;
//       - `custom/src/server/*.custom.ts`;
//       - `workflows/booking_overlaps.json`, built from the book's blocks.
describe('targets/booking/ holds the target', () => {
  test('target.json names targets/booking/spec.json and trial/acceptance/06-booking.test.mjs', () => {
    assertTargetFiles(T, { acceptance: 'trial/acceptance/06-booking.test.mjs', workflow: 'booking_overlaps' });
  });

  test('spec.json is a valid house spec with hooks and the cancel action on bookings', () => {
    assert.ok(existsSync(join(REPO, 'targets', T, 'spec.json')), `targets/${T}/spec.json should exist`);
    const spec = readJson(join(REPO, 'targets', T, 'spec.json'));
    assert.deepEqual(dist('http/spec.js').validateHouseSpec(spec), []);
    assert.ok(spec.resources.some((r) => (r.hooks ?? []).length > 0), 'the reference spec should declare hooks');
    const bookings = spec.resources.find((r) => r.path === 'bookings');
    assert.ok(bookings, 'the spec should have a bookings resource');
    assert.ok((bookings.actions ?? []).some((a) => a.name === 'cancel'), 'bookings should have the cancel action');
    assert.ok(spec.resources.some((r) => r.path === 'rooms'), 'the spec should have a rooms resource');
  });

  test('requests.md states the rules, every name in backticks', () => {
    assertRequestsName(T, ['/rooms', '/bookings', 'name', 'roomId', 'start', 'end', 'status', 'active', 'cancelled', 'cancel', 'id', 'error', 'YYYY-MM-DD']);
    assertStatusesNamed(T, [201, 200, 204, 400, 404, 409]);
    const text = requestsOf(T);
    assert.ok(namedInBackticks(text, '/rooms/<id>/bookings') || /`\/rooms\/[^`]*\/bookings`/.test(text), 'requests.md should name GET /rooms/<id>/bookings');
    assert.ok(/`\/bookings\/[^`]*\/cancel`/.test(text) || namedInBackticks(text, 'cancel'), 'requests.md should name POST /bookings/<id>/cancel');
  });
});

// The rules of § Interfaces, against the reference app.
describe('the reference booking app keeps the booking rules', () => {
  const ref = referenceApp(T, '/rooms');
  before(async () => { await ref.start(); }, { timeout: 20 * MIN });
  after(() => ref.stop());
  let n = 0;
  const room = async () => {
    const r = await ref.call('POST', '/rooms', { name: `Room ${++n}` });
    assert.equal(r.status, 201, `a room is created with 201: ${r.text}`);
    return r.body;
  };
  const book = (roomId, start, end, extra = {}) => ref.call('POST', '/bookings', { roomId, start, end, ...extra });
  const isError = (r) => assert.ok(r.body && typeof r.body.error === 'string' && r.body.error.length > 0, `an error answers {"error": <message>}, got ${r.text}`);

  test('a room has a required name; the server picks its id', async () => {
    ref.need();
    const r = await ref.call('POST', '/rooms', { name: 'Blue' });
    assert.equal(r.status, 201);
    assert.equal(r.body.name, 'Blue');
    assert.ok(r.body.id !== undefined && r.body.id !== null, 'the server picks the id');
    const bad = await ref.call('POST', '/rooms', {});
    assert.equal(bad.status, 400);
    isError(bad);
  });

  test('rooms: list, look up and delete (204, no body); unknown is 404', async () => {
    ref.need();
    const r = await room();
    assert.ok((await ref.call('GET', '/rooms')).body.some((x) => x.id === r.id));
    assert.equal((await ref.call('GET', `/rooms/${r.id}`)).status, 200);
    const del = await ref.call('DELETE', `/rooms/${r.id}`);
    assert.equal(del.status, 204);
    assert.equal(del.text, '', 'a delete answers 204 with no body');
    const gone = await ref.call('GET', `/rooms/${r.id}`);
    assert.equal(gone.status, 404);
    isError(gone);
  });

  test('a room that has any booking cannot be deleted (409)', async () => {
    ref.need();
    const r = await room();
    assert.equal((await book(r.id, '2031-01-01', '2031-01-03')).status, 201);
    const del = await ref.call('DELETE', `/rooms/${r.id}`);
    assert.equal(del.status, 409);
    isError(del);
    assert.equal((await ref.call('GET', `/rooms/${r.id}`)).status, 200);
  });

  test('a booking is made active, whatever status the body gives', async () => {
    ref.need();
    const r = await room();
    const b = await book(r.id, '2031-02-01', '2031-02-03', { status: 'cancelled' });
    assert.equal(b.status, 201);
    assert.equal(b.body.status, 'active');
    assert.equal(b.body.roomId, r.id);
    assert.equal(b.body.start, '2031-02-01');
    assert.equal(b.body.end, '2031-02-03');
  });

  test('a booking needs an existing room and YYYY-MM-DD dates, end after start (else 400)', async () => {
    ref.need();
    const r = await room();
    for (const [what, res] of [
      ['an unknown room', await book('no-such-room', '2031-03-01', '2031-03-02')],
      ['no room', await ref.call('POST', '/bookings', { start: '2031-03-01', end: '2031-03-02' })],
      ['no start', await ref.call('POST', '/bookings', { roomId: r.id, end: '2031-03-02' })],
      ['no end', await ref.call('POST', '/bookings', { roomId: r.id, start: '2031-03-01' })],
      ['a start not YYYY-MM-DD', await book(r.id, '01/03/2031', '2031-03-02')],
      ['an end not YYYY-MM-DD', await book(r.id, '2031-03-01', 'tomorrow')],
      ['an end equal to the start', await book(r.id, '2031-03-01', '2031-03-01')],
      ['an end before the start', await book(r.id, '2031-03-05', '2031-03-01')],
    ]) {
      assert.equal(res.status, 400, `${what} should be 400, got ${res.status} ${res.text}`);
      isError(res);
    }
    assert.deepEqual((await ref.call('GET', `/rooms/${r.id}/bookings`)).body, [], 'nothing is stored');
  });

  test('a booking that overlaps an active booking of the same room is 409, and nothing is stored', async () => {
    ref.need();
    const r = await room();
    const other = await room();
    assert.equal((await book(r.id, '2031-04-10', '2031-04-15')).status, 201);
    for (const [s, e] of [['2031-04-12', '2031-04-13'], ['2031-04-08', '2031-04-11'], ['2031-04-14', '2031-04-20'], ['2031-04-01', '2031-04-30']]) {
      const res = await book(r.id, s, e);
      assert.equal(res.status, 409, `${s}..${e} overlaps 2031-04-10..2031-04-15`);
      isError(res);
    }
    assert.equal((await ref.call('GET', `/rooms/${r.id}/bookings`)).body.length, 1, 'nothing is stored');
    assert.equal((await book(other.id, '2031-04-10', '2031-04-15')).status, 201, 'another room is free');
  });

  // Ticket 06, Part 3 (plan repair 4): the overlap check and the insert share one transaction. With the reference
  // hook this also passed before the fix (in-memory PGlite runs the check and the insert without yielding), so it
  // guards the rule; the test below, with a hook that yields, is the one that fails without the transaction.
  test('two overlapping bookings sent at once: one 201, one 409, and one booking stored', async () => {
    ref.need();
    const r = await room();
    const both = await Promise.all([book(r.id, '2031-09-01', '2031-09-05'), book(r.id, '2031-09-03', '2031-09-07')]);
    assert.deepEqual(both.map((x) => x.status).sort(), [201, 409], both.map((x) => `${x.status} ${x.text}`).join('\n'));
    assert.equal((await ref.call('GET', `/rooms/${r.id}/bookings`)).body.length, 1, 'exactly one booking is stored');
  });

  test('a booking ending on the day another starts does not overlap it', async () => {
    ref.need();
    const r = await room();
    assert.equal((await book(r.id, '2031-05-10', '2031-05-15')).status, 201);
    assert.equal((await book(r.id, '2031-05-15', '2031-05-18')).status, 201);
    assert.equal((await book(r.id, '2031-05-07', '2031-05-10')).status, 201);
  });

  test('GET /bookings, /bookings/<id> and /rooms/<id>/bookings; an unknown room or booking is 404', async () => {
    ref.need();
    const r = await room();
    const b = (await book(r.id, '2031-06-01', '2031-06-02')).body;
    assert.ok((await ref.call('GET', '/bookings')).body.some((x) => x.id === b.id));
    const one = await ref.call('GET', `/bookings/${b.id}`);
    assert.equal(one.status, 200);
    assert.equal(one.body.id, b.id);
    const ofRoom = await ref.call('GET', `/rooms/${r.id}/bookings`);
    assert.equal(ofRoom.status, 200);
    assert.deepEqual(ofRoom.body.map((x) => x.id), [b.id]);
    assert.equal((await ref.call('GET', '/rooms/no-such-room/bookings')).status, 404);
    assert.equal((await ref.call('GET', '/bookings/no-such-booking')).status, 404);
  });

  test('cancel answers the booking cancelled; cancelling again is 409; its dates are free again', async () => {
    ref.need();
    const r = await room();
    const b = (await book(r.id, '2031-07-01', '2031-07-05')).body;
    const c = await ref.call('POST', `/bookings/${b.id}/cancel`);
    assert.equal(c.status, 200);
    assert.equal(c.body.status, 'cancelled');
    assert.equal(c.body.id, b.id);
    assert.equal((await ref.call('GET', `/bookings/${b.id}`)).body.status, 'cancelled', 'the cancelled booking stays readable');
    const again = await ref.call('POST', `/bookings/${b.id}/cancel`);
    assert.equal(again.status, 409);
    isError(again);
    assert.equal((await book(r.id, '2031-07-02', '2031-07-04')).status, 201, 'a cancelled booking\'s dates are free');
    assert.equal((await ref.call('POST', '/bookings/no-such-booking/cancel')).status, 404);
  });

  test('bookings cannot be changed or deleted', async () => {
    ref.need();
    const r = await room();
    const b = (await book(r.id, '2031-08-01', '2031-08-05')).body;
    for (const [method, body] of [['PATCH', { end: '2031-08-09' }], ['PUT', { roomId: r.id, start: '2031-08-01', end: '2031-08-09' }], ['DELETE', undefined]]) {
      const res = await ref.call(method, `/bookings/${b.id}`, body);
      assert.ok(res.status >= 400, `${method} /bookings/<id> should be refused, got ${res.status}`);
    }
    const now = await ref.call('GET', `/bookings/${b.id}`);
    assert.equal(now.status, 200);
    assert.equal(now.body.end, '2031-08-05');
    assert.equal(now.body.status, 'active');
  });
});

// - [ ] `node trial/accept-backend.mjs booking` prints `booking: <N> passed, 0 failed`. The acceptance file was written
//       from `requests.md` alone. `accept-backend.mjs` copies `targets/<t>/custom/` into the app before generating
//       whenever the spec it builds declares hooks or actions.
test('node trial/accept-backend.mjs booking passes', { timeout: 120 * MIN }, async () => {
  assert.ok(existsSync(join(REPO, 'trial', 'acceptance', '06-booking.test.mjs')), 'trial/acceptance/06-booking.test.mjs should exist');
  const r = await exclusive(() => node(ACCEPT_BACKEND, [T], { timeoutMs: 60 * MIN }));
  assert.equal(r.status, 0, tail(r));
  const m = lines(r.stdout).map((l) => /^booking: (\d+) passed, 0 failed$/.exec(l)).find(Boolean);
  assert.ok(m && Number(m[1]) > 0, `expected "booking: <N> passed, 0 failed" in:\n${r.stdout}`);
});

// - [ ] `node trial/accept-ui.mjs booking` passes `booking_overlaps`, and `trial/stepper.mjs validate` reports it valid.
test('trial/stepper.mjs validate reports booking_overlaps valid', { timeout: 15 * MIN }, async () => {
  const wf = join(REPO, 'targets', T, 'workflows', 'booking_overlaps.json');
  assert.ok(existsSync(wf), 'targets/booking/workflows/booking_overlaps.json should exist');
  const r = await node(STEPPER_MJS, ['validate', '--spec', join(REPO, 'targets', T, 'spec.json'), '--name', T, wf], { timeoutMs: 10 * MIN });
  assert.equal(r.status, 0, tail(r));
  assert.ok(lines(r.stdout).includes('booking_overlaps: valid'), r.stdout);
});

test('node trial/accept-ui.mjs booking passes booking_overlaps', { timeout: 120 * MIN }, async () => {
  assert.ok(readdirSync(join(REPO, 'targets')).includes(T) && existsSync(join(REPO, 'targets', T, 'target.json')), 'booking should be wired');
  const r = await exclusive(() => node(ACCEPT_UI, [T], { timeoutMs: 90 * MIN }));
  assert.equal(r.status, 0, tail(r));
  const m = lines(r.stdout).map((l) => /^booking: (\d+) workflows passed, 0 failed, \d+ screenshots$/.exec(l)).find(Boolean);
  assert.ok(m && Number(m[1]) >= 1, `expected "booking: <W> workflows passed, 0 failed, <S> screenshots" in:\n${r.stdout}`);
  assert.match(r.stdout, /^\s*booking_overlaps: passed$/m, 'booking_overlaps should pass');
});

// Ticket 06, Part 3 (plan repair 4): in a generated app, a hook and the write it guards run in one transaction, and the
// hook's ctx.db is that transaction. The beforeCreate below checks, then yields to the event loop, then answers: without
// the transaction both concurrent creates pass the check before either inserts, and both answer 201. The afterCreate
// refuses one day after the insert: without the transaction the refused row stays stored.
const RACE_SPEC = {
  resources: [{
    name: 'Slot', path: 'slots', fields: [{ name: 'day', type: 'string' }], refs: [], operations: ['create', 'list'],
    filters: [], counters: [], hooks: ['beforeCreate', 'afterCreate'],
  }],
};
const RACE_CUSTOM = `import { eq } from "drizzle-orm";
import { slots, type Slot } from "../db/slot-schema.ts";
import type { CreateSlot } from "../shared/slot.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/** One slot per day: checks, waits 50 ms (any real work between a check and its write), then answers. */
export async function beforeCreate(input: CreateSlot, ctx: HookContext): Promise<CreateSlot> {
  const taken = await ctx.db.select({ id: slots.id }).from(slots).where(eq(slots.day, input.day)).limit(1);
  await new Promise((resolve) => setTimeout(resolve, 50));
  if (taken.length > 0) throw new HttpError(409, "that day is taken");
  return input;
}

/** Refuses the last day of the year after the insert: the refusal must undo the insert. */
export async function afterCreate(row: Slot, _ctx: HookContext): Promise<void> {
  if (row.day === "2031-12-31") throw new HttpError(409, "the last day of the year is closed");
}
`;

test('a hook and its write share one transaction: concurrent creates through a yielding check give one 201 and one 409; a refusing afterCreate stores nothing', { timeout: 20 * MIN }, async () => {
  const root = tempDir('tr2-race-');
  const app = join(root, 'app');
  mkdirSync(join(app, 'src', 'server'), { recursive: true });
  writeFileSync(join(root, 'slots.spec.json'), JSON.stringify(RACE_SPEC, null, 2));
  writeFileSync(join(app, 'src', 'server', 'slot.custom.ts'), RACE_CUSTOM);
  const b = await node(BUILD_JS, [join(root, 'slots.spec.json'), app], { timeoutMs: 15 * MIN });
  assert.equal(b.status, 0, `the app with a yielding beforeCreate should build and pass its gate:\n${tail(b)}`);
  const server = await startServer(app, '/slots');
  try {
    const post = (day) => server.call('POST', '/slots', { day });
    for (const day of ['2031-01-01', '2031-01-02', '2031-01-03']) {
      const both = await Promise.all([post(day), post(day)]);
      assert.deepEqual(both.map((x) => x.status).sort(), [201, 409], `${day}: ${both.map((x) => `${x.status} ${x.text}`).join(' | ')}`);
    }
    const closed = await post('2031-12-31');
    assert.equal(closed.status, 409, `afterCreate's HttpError answers its status: ${closed.text}`);
    const rows = (await server.call('GET', '/slots')).body;
    assert.deepEqual(rows.map((x) => x.day).sort(), ['2031-01-01', '2031-01-02', '2031-01-03'], `one slot per open day, and none for the refused one: ${JSON.stringify(rows)}`);
  } finally {
    server.stop();
  }
});
