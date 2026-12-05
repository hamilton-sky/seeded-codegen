import { randomUUID } from "node:crypto";
import { Router, type Request } from "express";
import { and, asc, count, eq, gt, gte, inArray, lt, ne, or, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { appointments, patients, practitioners } from "../db/schema.ts";
import {
  BLOCKING_STATUSES,
  STATUSES,
  appointmentCreateSchema,
  appointmentUpdateSchema,
  type AppointmentMove,
  type AppointmentStatus,
} from "../shared/appointments.ts";
import { isZonedDateTime, normalizeOffset, toUtcIso } from "../shared/common.ts";
import { HttpError, createLock, parseBody, requireRole, type Role } from "./http.ts";

type Row = typeof appointments.$inferSelect;

export function toApi(row: Row) {
  return {
    id: row.id,
    practitionerId: row.practitionerId,
    patientId: row.patientId,
    startsAt: toUtcIso(row.startsAt),
    minutes: row.minutes,
    endsAt: toUtcIso(row.endsAt),
    reason: row.reason,
    status: row.status,
    bookedBy: row.bookedBy,
  };
}

const parseInstant = (value: string) => new Date(Date.parse(normalizeOffset(value)));

function queryString(req: Request, name: string): string | undefined {
  const v = req.query[name];
  if (v === undefined) return undefined;
  if (typeof v !== "string") throw new HttpError(400, `${name} must be given once`);
  return v;
}

function queryInt(req: Request, name: string, fallback: number, min: number, max: number) {
  const v = queryString(req, name);
  if (v === undefined || v === "") return fallback;
  if (!/^\d+$/.test(v)) throw new HttpError(400, `${name} must be a whole number`);
  const n = Number(v);
  if (n < min || n > max) throw new HttpError(400, `${name} must be between ${min} and ${max}`);
  return n;
}

function queryInstant(req: Request, name: string): Date | undefined {
  const v = queryString(req, name);
  if (v === undefined || v === "") return undefined;
  if (!isZonedDateTime(v)) {
    throw new HttpError(400, `${name} must be a date-time with a time zone`);
  }
  return parseInstant(v);
}

interface MoveRule {
  roles: Role[];
  from: AppointmentStatus;
  to: AppointmentStatus;
  label: string;
}

const MOVE_RULES: Record<AppointmentMove, MoveRule> = {
  arrive: { roles: ["reception", "manager"], from: "booked", to: "arrived", label: "marked arrived" },
  finish: { roles: ["practitioner"], from: "arrived", to: "done", label: "marked done" },
  cancel: { roles: ["reception", "manager"], from: "booked", to: "cancelled", label: "cancelled" },
  "no-show": { roles: ["reception", "manager"], from: "booked", to: "no-show", label: "marked a no-show" },
};

export function appointmentsRouter(db: Db): Router {
  const router = Router();
  const lock = createLock();

  async function find(id: string) {
    const [row] = await db.select().from(appointments).where(eq(appointments.id, id));
    if (!row) throw new HttpError(404, `Appointment ${id} not found`);
    return row;
  }

  async function assertFree(opts: {
    selfId?: string;
    practitionerId: string;
    patientId: string;
    start: Date;
    end: Date;
  }) {
    const conds: SQL[] = [
      inArray(appointments.status, BLOCKING_STATUSES),
      lt(appointments.startsAt, opts.end),
      gt(appointments.endsAt, opts.start),
      or(
        eq(appointments.practitionerId, opts.practitionerId),
        eq(appointments.patientId, opts.patientId),
      )!,
    ];
    if (opts.selfId) conds.push(ne(appointments.id, opts.selfId));
    const clashes = await db
      .select()
      .from(appointments)
      .where(and(...conds))
      .limit(5);
    if (clashes.length === 0) return;
    const withPractitioner = clashes.some((c) => c.practitionerId === opts.practitionerId);
    throw new HttpError(
      409,
      withPractitioner
        ? "The practitioner already has an appointment at that time"
        : "The patient already has an appointment at that time",
    );
  }

  router.get("/", async (req, res) => {
    const conds: SQL[] = [];
    const practitionerId = queryString(req, "practitionerId");
    if (practitionerId) conds.push(eq(appointments.practitionerId, practitionerId));
    const patientId = queryString(req, "patientId");
    if (patientId) conds.push(eq(appointments.patientId, patientId));
    const status = queryString(req, "status");
    if (status) {
      if (!(STATUSES as readonly string[]).includes(status)) {
        throw new HttpError(400, `status must be one of ${STATUSES.join(", ")}`);
      }
      conds.push(eq(appointments.status, status));
    }
    const from = queryInstant(req, "startsAt.gte");
    if (from) conds.push(gte(appointments.startsAt, from));
    const to = queryInstant(req, "startsAt.lt");
    if (to) conds.push(lt(appointments.startsAt, to));
    const limit = queryInt(req, "limit", 20, 1, 1000);
    const offset = queryInt(req, "offset", 0, 0, Number.MAX_SAFE_INTEGER);

    const where = conds.length ? and(...conds) : undefined;
    const [{ total }] = await db.select({ total: count() }).from(appointments).where(where);
    const rows = await db
      .select()
      .from(appointments)
      .where(where)
      .orderBy(asc(appointments.startsAt), asc(appointments.id))
      .limit(limit)
      .offset(offset);
    res.json({ items: rows.map(toApi), total: Number(total) });
  });

  router.post("/", async (req, res) => {
    const caller = requireRole(req, ["reception", "manager"]);
    const input = parseBody(appointmentCreateSchema, req.body);
    const start = parseInstant(input.startsAt);
    if (start.getTime() < Date.now()) {
      throw new HttpError(400, "An appointment cannot be booked in the past");
    }
    const end = new Date(start.getTime() + input.minutes * 60_000);

    const row = await lock(async () => {
      const [p] = await db
        .select({ id: practitioners.id })
        .from(practitioners)
        .where(eq(practitioners.id, input.practitionerId));
      if (!p) throw new HttpError(400, `Unknown practitioner ${input.practitionerId}`);
      const [pt] = await db
        .select({ id: patients.id })
        .from(patients)
        .where(eq(patients.id, input.patientId));
      if (!pt) throw new HttpError(400, `Unknown patient ${input.patientId}`);
      await assertFree({
        practitionerId: input.practitionerId,
        patientId: input.patientId,
        start,
        end,
      });
      const [created] = await db
        .insert(appointments)
        .values({
          id: randomUUID(),
          practitionerId: input.practitionerId,
          patientId: input.patientId,
          startsAt: start,
          minutes: input.minutes,
          endsAt: end,
          reason: input.reason ?? null,
          status: "booked",
          bookedBy: caller.userId,
        })
        .returning();
      return created;
    });
    res.status(201).json(toApi(row));
  });

  router.get("/:id", async (req, res) => {
    res.json(toApi(await find(req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["reception", "manager"]);
    await find(req.params.id);
    const input = parseBody(appointmentUpdateSchema, req.body);
    const row = await lock(async () => {
      const current = await find(req.params.id);
      if (current.status !== "booked") {
        throw new HttpError(409, `Only a booked appointment can be changed; this one is ${current.status}`);
      }
      let start = current.startsAt;
      if (input.startsAt !== undefined) {
        start = parseInstant(input.startsAt);
        if (start.getTime() < Date.now()) {
          throw new HttpError(400, "An appointment cannot be moved into the past");
        }
      }
      const minutes = input.minutes ?? current.minutes;
      const end = new Date(start.getTime() + minutes * 60_000);
      const changes: Partial<Row> = { startsAt: start, minutes, endsAt: end };
      if (input.reason !== undefined) changes.reason = input.reason;
      if (input.startsAt !== undefined || input.minutes !== undefined) {
        await assertFree({
          selfId: current.id,
          practitionerId: current.practitionerId,
          patientId: current.patientId,
          start,
          end,
        });
      }
      const [updated] = await db
        .update(appointments)
        .set(changes)
        .where(eq(appointments.id, current.id))
        .returning();
      return updated;
    });
    res.json(toApi(row));
  });

  router.post("/:id/:move", async (req, res) => {
    const move = req.params.move as AppointmentMove;
    const rule = Object.hasOwn(MOVE_RULES, move) ? MOVE_RULES[move] : undefined;
    if (!rule) throw new HttpError(404, `Unknown action ${req.params.move}`);
    requireRole(req, rule.roles);
    const row = await lock(async () => {
      const current = await find(req.params.id);
      if (current.status !== rule.from) {
        throw new HttpError(
          409,
          `An appointment that is ${current.status} cannot be ${rule.label}; it must be ${rule.from}`,
        );
      }
      if (move === "no-show" && current.startsAt.getTime() > Date.now()) {
        throw new HttpError(409, "A patient can be marked a no-show only after the start time has passed");
      }
      const [updated] = await db
        .update(appointments)
        .set({ status: rule.to })
        .where(eq(appointments.id, current.id))
        .returning();
      return updated;
    });
    res.json(toApi(row));
  });

  return router;
}
