import { Router } from 'express';
import { and, asc, count, eq, gt, gte, inArray, lt, ne, or } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Db } from '../db/client.ts';
import { appointments, patients, practitioners } from '../db/schema.ts';
import { appointmentCreate, appointmentPatch, STATUSES } from '../shared/appointments.ts';
import { isoUtc } from '../shared/time.ts';
import {
  HttpError,
  parseBody,
  parseListQuery,
  queryText,
  queryZonedDate,
  requireCaller,
  type Role,
} from './common.ts';
import { serialized } from './lock.ts';

type Row = typeof appointments.$inferSelect;

// Statuses that hold their time. Cancelled and no-show appointments do not.
const HOLDING = ['booked', 'arrived', 'done'];

function out(row: Row) {
  return {
    id: row.id,
    practitionerId: row.practitionerId,
    patientId: row.patientId,
    startsAt: isoUtc(row.startsAt),
    minutes: row.minutes,
    endsAt: isoUtc(row.endsAt),
    reason: row.reason,
    status: row.status,
    bookedBy: row.bookedBy,
  };
}

async function findAppointment(db: Db, id: string): Promise<Row> {
  const [row] = await db.select().from(appointments).where(eq(appointments.id, id));
  if (!row) throw new HttpError(404, 'no such appointment');
  return row;
}

async function assertRefs(db: Db, practitionerId: string, patientId: string): Promise<void> {
  const [practitioner] = await db
    .select({ id: practitioners.id })
    .from(practitioners)
    .where(eq(practitioners.id, practitionerId));
  if (!practitioner) throw new HttpError(400, 'unknown practitioner');
  const [patient] = await db
    .select({ id: patients.id })
    .from(patients)
    .where(eq(patients.id, patientId));
  if (!patient) throw new HttpError(400, 'unknown patient');
}

// Refuses a slot that overlaps a holding appointment of the same practitioner or the same patient.
async function assertFree(
  db: Db,
  slot: { practitionerId: string; patientId: string; startsAt: Date; endsAt: Date; exceptId?: string },
): Promise<void> {
  const clash = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        inArray(appointments.status, HOLDING),
        or(
          eq(appointments.practitionerId, slot.practitionerId),
          eq(appointments.patientId, slot.patientId),
        ),
        lt(appointments.startsAt, slot.endsAt),
        gt(appointments.endsAt, slot.startsAt),
        slot.exceptId ? ne(appointments.id, slot.exceptId) : undefined,
      ),
    )
    .limit(1);
  if (clash.length > 0) {
    throw new HttpError(409, 'the practitioner or the patient already has an appointment at that time');
  }
}

interface Move {
  name: string;
  roles: Role[];
  from: string;
  to: string;
  check?: (row: Row) => void;
}

const MOVES: Move[] = [
  { name: 'arrive', roles: ['reception', 'manager'], from: 'booked', to: 'arrived' },
  { name: 'finish', roles: ['practitioner'], from: 'arrived', to: 'done' },
  { name: 'cancel', roles: ['reception', 'manager'], from: 'booked', to: 'cancelled' },
  {
    name: 'no-show',
    roles: ['reception', 'manager'],
    from: 'booked',
    to: 'no-show',
    check: (row) => {
      if (row.startsAt.getTime() > Date.now()) {
        throw new HttpError(409, 'a no-show can be marked only once the start time has passed');
      }
    },
  },
];

export function appointmentsRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const { limit, offset } = parseListQuery(query);
    const practitionerId = queryText(query.practitionerId);
    const patientId = queryText(query.patientId);
    const status = queryText(query.status);
    if (status !== undefined && !(STATUSES as readonly string[]).includes(status)) {
      throw new HttpError(400, `status must be one of ${STATUSES.join(', ')}`);
    }
    const from = queryZonedDate(query, 'startsAt.gte');
    const before = queryZonedDate(query, 'startsAt.lt');
    const where = and(
      practitionerId ? eq(appointments.practitionerId, practitionerId) : undefined,
      patientId ? eq(appointments.patientId, patientId) : undefined,
      status ? eq(appointments.status, status) : undefined,
      from ? gte(appointments.startsAt, from) : undefined,
      before ? lt(appointments.startsAt, before) : undefined,
    );
    const items = await db
      .select()
      .from(appointments)
      .where(where)
      .orderBy(asc(appointments.startsAt), asc(appointments.id))
      .limit(limit)
      .offset(offset);
    const [{ total }] = await db.select({ total: count() }).from(appointments).where(where);
    res.json({ items: items.map(out), total });
  });

  router.get('/:id', async (req, res) => {
    res.json(out(await findAppointment(db, req.params.id)));
  });

  router.post('/', async (req, res) => {
    const caller = requireCaller(req, ['reception', 'manager']);
    const input = parseBody(appointmentCreate, req.body);
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(startsAt.getTime() + input.minutes * 60_000);
    const row = await serialized(async () => {
      await assertRefs(db, input.practitionerId, input.patientId);
      if (startsAt.getTime() < Date.now()) {
        throw new HttpError(400, 'an appointment cannot be booked in the past');
      }
      await assertFree(db, {
        practitionerId: input.practitionerId,
        patientId: input.patientId,
        startsAt,
        endsAt,
      });
      const [created] = await db
        .insert(appointments)
        .values({
          id: randomUUID(),
          practitionerId: input.practitionerId,
          patientId: input.patientId,
          startsAt,
          minutes: input.minutes,
          endsAt,
          reason: input.reason ?? null,
          status: 'booked',
          bookedBy: caller.userId,
        })
        .returning();
      return created;
    });
    res.status(201).json(out(row));
  });

  router.patch('/:id', async (req, res) => {
    requireCaller(req, ['reception', 'manager']);
    const id = req.params.id;
    const input = parseBody(appointmentPatch, req.body ?? {});
    const row = await serialized(async () => {
      const current = await findAppointment(db, id);
      if (current.status !== 'booked') {
        throw new HttpError(409, `a ${current.status} appointment cannot be changed`);
      }
      const practitionerId = input.practitionerId ?? current.practitionerId;
      const patientId = input.patientId ?? current.patientId;
      const minutes = input.minutes ?? current.minutes;
      const startsAt = input.startsAt !== undefined ? new Date(input.startsAt) : current.startsAt;
      if (input.startsAt !== undefined && startsAt.getTime() < Date.now()) {
        throw new HttpError(400, 'an appointment cannot be moved into the past');
      }
      const endsAt = new Date(startsAt.getTime() + minutes * 60_000);
      await assertRefs(db, practitionerId, patientId);
      await assertFree(db, { practitionerId, patientId, startsAt, endsAt, exceptId: id });
      const [updated] = await db
        .update(appointments)
        .set({
          practitionerId,
          patientId,
          startsAt,
          minutes,
          endsAt,
          reason: input.reason !== undefined ? input.reason : current.reason,
        })
        .where(eq(appointments.id, id))
        .returning();
      return updated;
    });
    res.json(out(row));
  });

  for (const move of MOVES) {
    router.post(`/:id/${move.name}`, async (req, res) => {
      requireCaller(req, move.roles);
      const id = req.params.id;
      const row = await serialized(async () => {
        const current = await findAppointment(db, id);
        if (current.status !== move.from) {
          throw new HttpError(409, `cannot ${move.name} an appointment that is ${current.status}`);
        }
        move.check?.(current);
        const [updated] = await db
          .update(appointments)
          .set({ status: move.to })
          .where(eq(appointments.id, id))
          .returning();
        return updated;
      });
      res.json(out(row));
    });
  }

  return router;
}
