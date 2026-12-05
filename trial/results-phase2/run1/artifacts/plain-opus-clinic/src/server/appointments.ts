import express from "express";
import type { Router } from "express";
import { and, asc, count, eq, gt, gte, lt, ne, notInArray, or } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { appointments, patients, practitioners } from "../db/schema.ts";
import {
  appointmentCreate,
  appointmentUpdate,
  FREEING_STATUSES,
  MOVES,
  STATUSES,
} from "../shared/appointments.ts";
import type { Move, Status } from "../shared/appointments.ts";
import { isZonedDateTime } from "../shared/common.ts";
import { HttpError, newId, parseBody, requireRole } from "./http.ts";
import type { Role } from "./http.ts";

type AppointmentRow = typeof appointments.$inferSelect;

/** UTC, ending in Z, without zero milliseconds. */
export function utc(d: Date): string {
  return d.toISOString().replace(/\.000Z$/, "Z");
}

function toJson(row: AppointmentRow) {
  return {
    id: row.id,
    practitionerId: row.practitionerId,
    patientId: row.patientId,
    startsAt: utc(row.startsAt),
    minutes: row.minutes,
    endsAt: utc(row.endsAt),
    reason: row.reason,
    status: row.status,
    bookedBy: row.bookedBy,
  };
}

function qstr(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (Array.isArray(v) && typeof v[0] === "string") return v[0];
  return undefined;
}

function qint(v: unknown, name: string, fallback: number, max: number): number {
  const s = qstr(v);
  if (s === undefined || s === "") return fallback;
  if (!/^\d+$/.test(s)) throw new HttpError(400, `${name} must be a whole number of 0 or more`);
  return Math.min(Number(s), max);
}

/** Writes that check for double bookings run one at a time. */
let chain: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

const MOVE_RULES: Record<Move, { roles: readonly Role[]; from: Status; to: Status }> = {
  arrive: { roles: ["reception", "manager"], from: "booked", to: "arrived" },
  finish: { roles: ["practitioner"], from: "arrived", to: "done" },
  cancel: { roles: ["reception", "manager"], from: "booked", to: "cancelled" },
  "no-show": { roles: ["reception", "manager"], from: "booked", to: "no-show" },
};

export function appointmentsRouter(db: Db): Router {
  const r = express.Router();

  async function find(id: string): Promise<AppointmentRow> {
    const [row] = await db.select().from(appointments).where(eq(appointments.id, id));
    if (!row) throw new HttpError(404, `No appointment with id ${id}`);
    return row;
  }

  async function assertRefs(practitionerId?: string, patientId?: string) {
    if (practitionerId !== undefined) {
      const [p] = await db.select({ id: practitioners.id }).from(practitioners).where(eq(practitioners.id, practitionerId));
      if (!p) throw new HttpError(400, `Unknown practitioner ${practitionerId}`);
    }
    if (patientId !== undefined) {
      const [p] = await db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
      if (!p) throw new HttpError(400, `Unknown patient ${patientId}`);
    }
  }

  async function assertFree(slot: {
    practitionerId: string;
    patientId: string;
    startsAt: Date;
    endsAt: Date;
    excludeId?: string;
  }) {
    const conds: (SQL | undefined)[] = [
      lt(appointments.startsAt, slot.endsAt),
      gt(appointments.endsAt, slot.startsAt),
      notInArray(appointments.status, [...FREEING_STATUSES]),
      or(eq(appointments.practitionerId, slot.practitionerId), eq(appointments.patientId, slot.patientId)),
    ];
    if (slot.excludeId) conds.push(ne(appointments.id, slot.excludeId));
    const [clash] = await db.select().from(appointments).where(and(...conds)).limit(1);
    if (clash) {
      throw new HttpError(
        409,
        clash.practitionerId === slot.practitionerId
          ? "The practitioner already has an appointment at that time"
          : "The patient already has an appointment at that time",
      );
    }
  }

  r.get("/", async (req, res) => {
    const conds: (SQL | undefined)[] = [];
    const practitionerId = qstr(req.query.practitionerId);
    if (practitionerId) conds.push(eq(appointments.practitionerId, practitionerId));
    const patientId = qstr(req.query.patientId);
    if (patientId) conds.push(eq(appointments.patientId, patientId));
    const status = qstr(req.query.status);
    if (status) {
      if (!(STATUSES as readonly string[]).includes(status)) {
        throw new HttpError(400, `status must be one of ${STATUSES.join(", ")}`);
      }
      conds.push(eq(appointments.status, status));
    }
    const rangeDate = (key: string): Date | undefined => {
      const v = qstr(req.query[key]);
      if (!v) return undefined;
      if (!isZonedDateTime(v)) {
        throw new HttpError(400, `${key} must be a date-time with a time zone, like 2031-04-10T09:30:00Z`);
      }
      return new Date(v);
    };
    const from = rangeDate("startsAt.gte");
    if (from) conds.push(gte(appointments.startsAt, from));
    const to = rangeDate("startsAt.lt");
    if (to) conds.push(lt(appointments.startsAt, to));
    const limit = qint(req.query.limit, "limit", 20, 1000);
    const offset = qint(req.query.offset, "offset", 0, Number.MAX_SAFE_INTEGER);
    const where = and(...conds);
    const [{ n }] = await db.select({ n: count() }).from(appointments).where(where);
    const rows = await db
      .select()
      .from(appointments)
      .where(where)
      .orderBy(asc(appointments.startsAt), asc(appointments.id))
      .limit(limit)
      .offset(offset);
    res.json({ items: rows.map(toJson), total: Number(n) });
  });

  r.post("/", async (req, res) => {
    const bookedBy = requireRole(req, ["reception", "manager"]);
    const data = parseBody(appointmentCreate, req.body);
    await assertRefs(data.practitionerId, data.patientId);
    const startsAt = new Date(data.startsAt);
    const endsAt = new Date(startsAt.getTime() + data.minutes * 60_000);
    const row = await serialize(async () => {
      await assertFree({ practitionerId: data.practitionerId, patientId: data.patientId, startsAt, endsAt });
      const [inserted] = await db
        .insert(appointments)
        .values({
          id: newId(),
          practitionerId: data.practitionerId,
          patientId: data.patientId,
          startsAt,
          minutes: data.minutes,
          endsAt,
          reason: data.reason ?? null,
          status: "booked",
          bookedBy,
        })
        .returning();
      return inserted;
    });
    res.status(201).json(toJson(row));
  });

  r.get("/:id", async (req, res) => {
    res.json(toJson(await find(req.params.id)));
  });

  r.patch("/:id", async (req, res) => {
    requireRole(req, ["reception", "manager"]);
    await find(req.params.id);
    const data = parseBody(appointmentUpdate, req.body);
    await assertRefs(data.practitionerId, data.patientId);
    const row = await serialize(async () => {
      const current = await find(req.params.id);
      if (current.status !== "booked") {
        throw new HttpError(409, `Only a booked appointment can be changed; this one is ${current.status}`);
      }
      const practitionerId = data.practitionerId ?? current.practitionerId;
      const patientId = data.patientId ?? current.patientId;
      const startsAt = data.startsAt !== undefined ? new Date(data.startsAt) : current.startsAt;
      const minutes = data.minutes ?? current.minutes;
      const endsAt = new Date(startsAt.getTime() + minutes * 60_000);
      await assertFree({ practitionerId, patientId, startsAt, endsAt, excludeId: current.id });
      const [updated] = await db
        .update(appointments)
        .set({
          practitionerId,
          patientId,
          startsAt,
          minutes,
          endsAt,
          reason: data.reason !== undefined ? data.reason : current.reason,
        })
        .where(eq(appointments.id, current.id))
        .returning();
      return updated;
    });
    res.json(toJson(row));
  });

  r.post("/:id/:move", async (req, res) => {
    const move = req.params.move;
    if (!(MOVES as readonly string[]).includes(move)) {
      throw new HttpError(404, `Unknown action ${move}`);
    }
    const rule = MOVE_RULES[move as Move];
    requireRole(req, rule.roles);
    await find(req.params.id);
    const row = await serialize(async () => {
      const current = await find(req.params.id);
      if (current.status !== rule.from) {
        throw new HttpError(409, `Cannot ${move} an appointment that is ${current.status}`);
      }
      if (move === "no-show" && current.startsAt.getTime() > Date.now()) {
        throw new HttpError(409, "A no-show can only be marked once the appointment's start time has passed");
      }
      const [updated] = await db
        .update(appointments)
        .set({ status: rule.to })
        .where(eq(appointments.id, current.id))
        .returning();
      return updated;
    });
    res.json(toJson(row));
  });

  return r;
}
