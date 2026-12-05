import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, count, eq, gt, gte, inArray, lt, ne, or, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { appointments, patients, practitioners, type AppointmentRow } from "../db/schema.ts";
import {
  appointmentCreateSchema,
  appointmentUpdateSchema,
  BLOCKING_STATUSES,
  STATUSES,
  type Appointment,
  type AppointmentMove,
  type AppointmentStatus,
} from "../shared/appointments.ts";
import { isZonedDateTime, toUtcString } from "../shared/common.ts";
import { createLock, HttpError, parseBody, requireRole, type Role } from "./http.ts";

export function toAppointment(row: AppointmentRow): Appointment {
  return {
    id: row.id,
    practitionerId: row.practitionerId,
    patientId: row.patientId,
    startsAt: toUtcString(row.startsAt),
    minutes: row.minutes,
    endsAt: toUtcString(row.endsAt),
    reason: row.reason ?? null,
    status: row.status as AppointmentStatus,
    bookedBy: row.bookedBy,
  };
}

interface MoveRule {
  from: AppointmentStatus;
  to: AppointmentStatus;
  roles: Role[];
  what: string;
  afterStart?: boolean;
}

const MOVE_RULES: Record<AppointmentMove, MoveRule> = {
  arrive: { from: "booked", to: "arrived", roles: ["reception", "manager"], what: "mark a patient arrived" },
  finish: { from: "arrived", to: "done", roles: ["practitioner"], what: "mark an appointment done" },
  cancel: { from: "booked", to: "cancelled", roles: ["reception", "manager"], what: "cancel an appointment" },
  "no-show": {
    from: "booked",
    to: "no-show",
    roles: ["reception", "manager"],
    what: "mark a no-show",
    afterStart: true,
  },
};

function queryString(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new HttpError(400, `${name} must be given once`);
  return value;
}

function queryInt(value: unknown, name: string, fallback: number, min: number, max: number): number {
  const raw = queryString(value, name);
  if (raw === undefined || raw === "") return fallback;
  if (!/^\d+$/.test(raw)) throw new HttpError(400, `${name} must be a whole number`);
  const n = Number(raw);
  if (n < min || n > max) throw new HttpError(400, `${name} must be between ${min} and ${max}`);
  return n;
}

function queryDate(value: unknown, name: string): Date | undefined {
  const raw = queryString(value, name);
  if (raw === undefined || raw === "") return undefined;
  if (!isZonedDateTime(raw)) throw new HttpError(400, `${name} must be a date-time with a time zone`);
  return new Date(raw);
}

export function appointmentsRouter(db: Db) {
  const router = Router();
  const withLock = createLock();

  async function find(id: string) {
    const [row] = await db.select().from(appointments).where(eq(appointments.id, id));
    if (!row) throw new HttpError(404, `No appointment with id ${id}`);
    return row;
  }

  async function checkRefs(practitionerId: string, patientId: string) {
    const [p] = await db.select({ id: practitioners.id }).from(practitioners).where(eq(practitioners.id, practitionerId));
    if (!p) throw new HttpError(400, `practitionerId: no practitioner with id ${practitionerId}`);
    const [q] = await db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
    if (!q) throw new HttpError(400, `patientId: no patient with id ${patientId}`);
  }

  function checkFuture(startsAt: Date) {
    if (startsAt.getTime() < Date.now()) throw new HttpError(400, "startsAt: an appointment cannot be booked in the past");
  }

  async function checkFree(slot: {
    practitionerId: string;
    patientId: string;
    startsAt: Date;
    endsAt: Date;
    exceptId?: string;
  }) {
    const conditions: SQL[] = [
      inArray(appointments.status, BLOCKING_STATUSES),
      or(eq(appointments.practitionerId, slot.practitionerId), eq(appointments.patientId, slot.patientId))!,
      lt(appointments.startsAt, slot.endsAt),
      gt(appointments.endsAt, slot.startsAt),
    ];
    if (slot.exceptId) conditions.push(ne(appointments.id, slot.exceptId));
    const [clash] = await db.select().from(appointments).where(and(...conditions)).limit(1);
    if (clash) {
      const who = clash.practitionerId === slot.practitionerId ? "The practitioner" : "The patient";
      throw new HttpError(
        409,
        `${who} already has an appointment from ${toUtcString(clash.startsAt)} to ${toUtcString(clash.endsAt)}`,
      );
    }
  }

  router.get("/", async (req, res) => {
    const q = req.query;
    const conditions: SQL[] = [];
    const practitionerId = queryString(q.practitionerId, "practitionerId");
    if (practitionerId) conditions.push(eq(appointments.practitionerId, practitionerId));
    const patientId = queryString(q.patientId, "patientId");
    if (patientId) conditions.push(eq(appointments.patientId, patientId));
    const status = queryString(q.status, "status");
    if (status) {
      if (!(STATUSES as readonly string[]).includes(status)) {
        throw new HttpError(400, `status must be one of ${STATUSES.join(", ")}`);
      }
      conditions.push(eq(appointments.status, status));
    }
    const from = queryDate(q["startsAt.gte"], "startsAt.gte");
    if (from) conditions.push(gte(appointments.startsAt, from));
    const to = queryDate(q["startsAt.lt"], "startsAt.lt");
    if (to) conditions.push(lt(appointments.startsAt, to));
    const limit = queryInt(q.limit, "limit", 20, 1, 1000);
    const offset = queryInt(q.offset, "offset", 0, 0, Number.MAX_SAFE_INTEGER);

    const where = conditions.length ? and(...conditions) : undefined;
    const rows = await db
      .select()
      .from(appointments)
      .where(where)
      .orderBy(asc(appointments.startsAt), asc(appointments.createdAt), asc(appointments.id))
      .limit(limit)
      .offset(offset);
    const [{ total }] = (await db.select({ total: count() }).from(appointments).where(where)) as [{ total: number }];
    res.json({ items: rows.map(toAppointment), total: Number(total) });
  });

  router.get("/:id", async (req, res) => {
    res.json(toAppointment(await find(req.params.id)));
  });

  router.post("/", async (req, res) => {
    const who = requireRole(req, ["reception", "manager"], "book an appointment");
    const input = parseBody(appointmentCreateSchema, req.body);
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(startsAt.getTime() + input.minutes * 60_000);
    const row = await withLock(async () => {
      await checkRefs(input.practitionerId, input.patientId);
      checkFuture(startsAt);
      await checkFree({ practitionerId: input.practitionerId, patientId: input.patientId, startsAt, endsAt });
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
          status: "booked",
          bookedBy: who.userId,
        })
        .returning();
      return created!;
    });
    res.status(201).json(toAppointment(row));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["reception", "manager"], "change an appointment");
    await find(req.params.id);
    const patch = parseBody(appointmentUpdateSchema, req.body);
    const row = await withLock(async () => {
      const current = await find(req.params.id);
      if (current.status !== "booked") {
        throw new HttpError(409, `Only a booked appointment can be changed; this one is ${current.status}`);
      }
      const practitionerId = patch.practitionerId ?? current.practitionerId;
      const patientId = patch.patientId ?? current.patientId;
      const startsAt = patch.startsAt !== undefined ? new Date(patch.startsAt) : current.startsAt;
      const minutes = patch.minutes ?? current.minutes;
      const endsAt = new Date(startsAt.getTime() + minutes * 60_000);
      if (patch.practitionerId !== undefined || patch.patientId !== undefined) {
        await checkRefs(practitionerId, patientId);
      }
      if (patch.startsAt !== undefined) checkFuture(startsAt);
      await checkFree({ practitionerId, patientId, startsAt, endsAt, exceptId: current.id });
      const [updated] = await db
        .update(appointments)
        .set({
          practitionerId,
          patientId,
          startsAt,
          minutes,
          endsAt,
          reason: patch.reason !== undefined ? patch.reason : current.reason,
        })
        .where(eq(appointments.id, current.id))
        .returning();
      return updated!;
    });
    res.json(toAppointment(row));
  });

  for (const move of Object.keys(MOVE_RULES) as AppointmentMove[]) {
    const rule = MOVE_RULES[move];
    router.post(`/:id/${move}`, async (req, res) => {
      requireRole(req, rule.roles, rule.what);
      await find(req.params.id);
      const row = await withLock(async () => {
        const current = await find(req.params.id);
        if (current.status !== rule.from) {
          throw new HttpError(409, `Cannot ${move} an appointment that is ${current.status}; it must be ${rule.from}`);
        }
        if (rule.afterStart && current.startsAt.getTime() > Date.now()) {
          throw new HttpError(409, "A no-show can only be marked once the appointment's start time has passed");
        }
        const [updated] = await db
          .update(appointments)
          .set({ status: rule.to })
          .where(eq(appointments.id, current.id))
          .returning();
        return updated!;
      });
      res.json(toAppointment(row));
    });
  }

  return router;
}
