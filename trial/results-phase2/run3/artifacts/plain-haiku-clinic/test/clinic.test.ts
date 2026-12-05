import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { openDatabase } from '../src/db/client.ts';
import { createApp } from '../src/server/app.ts';

type Headers = Record<string, string>;

const MANAGER: Headers = { 'x-user-id': 'maria', 'x-user-role': 'manager' };
const RECEPTION: Headers = { 'x-user-id': 'joao', 'x-user-role': 'reception' };
const PRACTITIONER: Headers = { 'x-user-id': 'ines', 'x-user-role': 'practitioner' };

test('the clinic rules hold over HTTP', async () => {
  const { db } = await openDatabase();
  const server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const call = async (method: string, path: string, headers: Headers, body?: unknown) => {
    const res = await fetch(base + path, {
      method,
      headers: body === undefined ? headers : { ...headers, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  };

  try {
    const practitioner = await call('POST', '/practitioners', MANAGER, {
      fullName: 'Ines Costa',
      specialty: 'dental',
      phone: '+351 210 000 001',
    });
    assert.equal(practitioner.status, 201);
    const patient = await call('POST', '/patients', {}, { fullName: 'Rui Alves', phone: '+351 910 000 002' });
    assert.equal(patient.status, 201);
    const p: string = practitioner.body.id;
    const q: string = patient.body.id;

    assert.equal((await call('POST', '/practitioners', RECEPTION, { fullName: 'X', specialty: 'general', phone: '1' })).status, 403);

    const first = await call('POST', '/appointments', RECEPTION, {
      practitionerId: p,
      patientId: q,
      startsAt: '2031-04-10T09:30:00+01:00',
      minutes: 30,
      reason: 'check-up',
      status: 'done',
      bookedBy: 'nobody',
    });
    assert.equal(first.status, 201);
    assert.equal(first.body.startsAt, '2031-04-10T08:30:00Z');
    assert.equal(first.body.endsAt, '2031-04-10T09:00:00Z');
    assert.equal(first.body.status, 'booked');
    assert.equal(first.body.bookedBy, 'joao');
    const id: string = first.body.id;

    const clash = await call('POST', '/appointments', RECEPTION, {
      practitionerId: p,
      patientId: q,
      startsAt: '2031-04-10T08:45:00Z',
      minutes: 30,
    });
    assert.equal(clash.status, 409);

    const touching = await call('POST', '/appointments', RECEPTION, {
      practitionerId: p,
      patientId: q,
      startsAt: '2031-04-10T09:00:00Z',
      minutes: 15,
    });
    assert.equal(touching.status, 201);

    const noZone = await call('POST', '/appointments', RECEPTION, {
      practitionerId: p,
      patientId: q,
      startsAt: '2031-04-10T10:00:00',
      minutes: 30,
    });
    assert.equal(noZone.status, 400);

    const badLength = await call('POST', '/appointments', RECEPTION, {
      practitionerId: p,
      patientId: q,
      startsAt: '2031-04-10T10:00:00Z',
      minutes: 20,
    });
    assert.equal(badLength.status, 400);

    const anonymous = await call('POST', '/appointments', {}, {
      practitionerId: p,
      patientId: q,
      startsAt: '2031-04-10T11:00:00Z',
      minutes: 30,
    });
    assert.equal(anonymous.status, 401);

    const past = await call('POST', '/appointments', RECEPTION, {
      practitionerId: p,
      patientId: q,
      startsAt: '2020-01-01T10:00:00Z',
      minutes: 30,
    });
    assert.equal(past.status, 400);

    const arrived = await call('POST', `/appointments/${id}/arrive`, RECEPTION);
    assert.equal(arrived.status, 200);
    assert.equal(arrived.body.status, 'arrived');

    assert.equal((await call('POST', `/appointments/${id}/finish`, RECEPTION)).status, 403);

    const done = await call('POST', `/appointments/${id}/finish`, PRACTITIONER);
    assert.equal(done.status, 200);
    assert.equal(done.body.status, 'done');

    assert.equal((await call('POST', `/appointments/${id}/cancel`, RECEPTION)).status, 409);
    assert.equal((await call('DELETE', `/practitioners/${p}`, MANAGER)).status, 409);
    assert.equal((await call('DELETE', `/patients/${q}`, MANAGER)).status, 409);

    const list = await call('GET', `/appointments?practitionerId=${p}`, {});
    assert.equal(list.status, 200);
    assert.equal(list.body.total, 2);
    assert.equal(list.body.items[0].id, id);

    assert.equal((await call('GET', '/appointments/nope', {})).status, 404);
    assert.equal((await call('GET', '/appointments?startsAt.gte=2031-04-10', {})).status, 400);
  } finally {
    server.close();
  }
});
