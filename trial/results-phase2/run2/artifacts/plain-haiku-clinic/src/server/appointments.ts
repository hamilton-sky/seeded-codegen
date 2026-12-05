import { and, asc, count, eq, gt, gte, inArray, lt, ne, or, type SQL } from "drizzle-orm";
import { Router } from "express";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { appointments, patients, practitioners } from "../db/schema.ts";
import { appointmentCreate, appointmentPatch, appointmentStatuses } from "../shared/appointments.ts";
import type { AppointmentStatus } from "../shared/appointments.ts";
import { parseZoned } from "../shared/datetime.ts";
import { HttpError, paging, parseBody, queryString, requireUser, type Role } from "./http.ts";
import { serialized } from "./lock.ts";

type Row = typeof appointments.$inferSelect;

const BUSY: AppointmentStatus[] = ["booked", "arrived", "done"];
const MINUTE = 60_000;

export function appointmentJson(r: Row) {
  return {
    id: r.id,
    practitionerId: r.practitionerId,
    patientId: r.patientId,
    startsAt: r.startsAt.toISOString(),
    minutes: r.minutes,
    endsAt: r.endsAt.toISOString(),
    reason: r.reason ?? null,
    status: r.status,
    bookedBy: r.bookedBy,
  };
}

async function findOne(db: Db, id: string): Promise<Row> {
  const [row] = await db.select().from(appointments).where(eq(appointments.id, id));
  if (!row) throw new HttpError(404, "appointment not found");
  return row;
}

async function assertExists(db: Db, kind: "practitioner" | "patient", id: string): Promise<void> {
  const found =
    kind === "practitioner"
      ? await db.select({ id: practitioners.id }).from(practitioners).where(eq(practitioners.id, id))
      : await db.select({ id: patients.id }).from(patients).where(eq(patients.id, id));
  if (found.length === 0) throw new HttpError(400, `unknown ${kind}`);
}

function assertNotPast(start: Date): void {
  if (start.getTime() < Date.now()) throw new HttpError(400, "startsAt is in the past");
}

// A practitioner or a patient may not have two live appointments that overlap.
// Cancelled and no-show appointments do not count; back-to-back appointments are fine.
async function assertFree(
  db: Db,
  args: { practitionerId: string; patientId: string; start: Date; end: Date; exceptId?: string },
): Promise<void> {
  const clash = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        or(eq(appointments.practitionerId, args.practitionerId), eq(appointments.patientId, args.patientId)),
        inArray(appointments.status, BUSY),
        lt(appointments.startsAt, args.end),
        gt(appointments.endsAt, args.start),
        args.exceptId ? ne(appointments.id, args.exceptId) : undefined,
      ),
    )
    .limit(1);
  if (clash.length > 0) {
    throw new HttpError(409, "the practitioner or the patient already has an appointment at that time");
  }
}

interface Move {
  name: string;
  roles: Role[];
  from: AppointmentStatus;
  to: AppointmentStatus;
  refuse?: (row: Row) => string | undefined;
}

export function appointmentsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const { limit, offset } = paging(req);
    const conds: (SQL | undefined)[] = [];
    const practitionerId = queryString(req, "practitionerId");
    if (practitionerId !== undefined) conds.push(eq(appointments.practitionerId, practitionerId));
    const patientId = queryString(req, "patientId");
    if (patientId !== undefined) conds.push(eq(appointments.patientId, patientId));
    const status = queryString(req, "status");
    if (status !== undefined) {
      if (!(appointmentStatuses as readonly string[]).includes(status)) {
        throw new HttpError(400, "status must be booked, arrived, done, cancelled or no-show");
      }
      conds.push(eq(appointments.status, status as AppointmentStatus));
    }
    const from = queryString(req, "startsAt.gte");
    if (from !== undefined) {
      const d = parseZoned(from);
      if (!d) throw new HttpError(400, "startsAt.gte must be a date-time with a time zone");
      conds.push(gte(appointments.startsAt, d));
    }
    const to = queryString(req, "startsAt.lt");
    if (to !== undefined) {
      const d = parseZoned(to);
      if (!d) throw new HttpError(400, "startsAt.lt must be a date-time with a time zone");
      conds.push(lt(appointments.startsAt, d));
    }
    const where = and(...conds);
    const [items, totals] = await Promise.all([
      db
        .select()
        .from(appointments)
        .where(where)
        .orderBy(asc(appointments.startsAt), asc(appointments.id))
        .limit(limit)
        .offset(offset),
      db.select({ total: count() }).from(appointments).where(where),
    ]);
    res.json({ items: items.map(appointmentJson), total: Number(totals[0]?.total ?? 0) });
  });

  router.post("/", async (req, res) => {
    const userId = requireUser(req, ["reception", "manager"]);
    const body = parseBody(appointmentCreate, req.body);
    assertNotPast(body.startsAt);
    const row = await serialized(async () => {
      await assertExists(db, "practitioner", body.practitionerId);
      await assertExists(db, "patient", body.patientId);
      const endsAt = new Date(body.startsAt.getTime() + body.minutes * MINUTE);
      await assertFree(db, {
        practitionerId: body.practitionerId,
        patientId: body.patientId,
        start: body.startsAt,
        end: endsAt,
      });
      const [created] = await db
        .insert(appointments)
        .values({
          id: randomUUID(),
          practitionerId: body.practitionerId,
          patientId: body.patientId,
          startsAt: body.startsAt,
          minutes: body.minutes,
          endsAt,
          reason: body.reason ?? null,
          status: "booked",
          bookedBy: userId,
        })
        .returning();
      return created;
    });
    res.status(201).json(appointmentJson(row));
  });

  router.get("/:id", async (req, res) => {
    res.json(appointmentJson(await findOne(db, req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    requireUser(req, ["reception", "manager"]);
    const current = await findOne(db, req.params.id);
    const body = parseBody(appointmentPatch, req.body);
    if (body.startsAt && body.startsAt.getTime() !== current.startsAt.getTime()) {
      assertNotPast(body.startsAt);
    }
    const row = await serialized(async () => {
      const fresh = await findOne(db, current.id);
      if (fresh.status !== "booked") {
        throw new HttpError(409, `a ${fresh.status} appointment cannot be changed`);
      }
      const practitionerId = body.practitionerId ?? fresh.practitionerId;
      const patientId = body.patientId ?? fresh.patientId;
      const minutes = body.minutes ?? fresh.minutes;
      const startsAt = body.startsAt ?? fresh.startsAt;
      const endsAt = new Date(startsAt.getTime() + minutes * MINUTE);
      if (body.practitionerId !== undefined) await assertExists(db, "practitioner", practitionerId);
      if (body.patientId !== undefined) await assertExists(db, "patient", patientId);
      await assertFree(db, { practitionerId, patientId, start: startsAt, end: endsAt, exceptId: fresh.id });
      const reason = body.reason === undefined ? fresh.reason : (body.reason ?? null);
      const [updated] = await db
        .update(appointments)
        .set({ practitionerId, patientId, startsAt, minutes, endsAt, reason })
        .where(eq(appointments.id, fresh.id))
        .returning();
      return updated;
    });
    res.json(appointmentJson(row));
  });

  const moves: Move[] = [
    { name: "arrive", roles: ["reception", "manager"], from: "booked", to: "arrived" },
    { name: "finish", roles: ["practitioner"], from: "arrived", to: "done" },
    { name: "cancel", roles: ["reception", "manager"], from: "booked", to: "cancelled" },
    {
      name: "no-show",
      roles: ["reception", "manager"],
      from: "booked",
      to: "no-show",
      refuse: (row) => (row.startsAt.getTime() > Date.now() ? "the start time has not passed yet" : undefined),
    },
  ];
  for (const m of moves) {
    router.post(`/:id/${m.name}`, async (req, res) => {
      requireUser(req, m.roles);
      const row = await serialized(async () => {
        const current = await findOne(db, req.params.id);
        if (current.status !== m.from) {
          throw new HttpError(409, `cannot ${m.name} an appointment that is ${current.status}`);
        }
        const refusal = m.refuse?.(current);
        if (refusal) throw new HttpError(409, refusal);
        const [updated] = await db
          .update(appointments)
          .set({ status: m.to })
          .where(eq(appointments.id, current.id))
          .returning();
        return updated;
      });
      res.json(appointmentJson(row));
    });
  }

  return router;
}
