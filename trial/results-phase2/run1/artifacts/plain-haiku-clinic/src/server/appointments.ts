import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, count, eq, gte, inArray, lt, or, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { appointments, patients, practitioners } from "../db/schema.ts";
import { APPOINTMENT_STATUSES, appointmentInput, appointmentPatch } from "../shared/appointments.ts";
import { zonedDateTime, type Role } from "../shared/common.ts";
import type { AppContext } from "./context.ts";
import { HttpError, listPage, queryText, requireRole } from "./http.ts";

type Row = typeof appointments.$inferSelect;

const MINUTE_MS = 60_000;
/** Statuses that hold their time: a cancelled appointment or a no-show frees it. */
const HOLDING = ["booked", "arrived", "done"];

export function toAppointment(row: Row) {
  return {
    id: row.id,
    practitionerId: row.practitionerId,
    patientId: row.patientId,
    startsAt: row.startsAt.toISOString(),
    minutes: row.minutes,
    endsAt: new Date(row.startsAt.getTime() + row.minutes * MINUTE_MS).toISOString(),
    reason: row.reason ?? null,
    status: row.status,
    bookedBy: row.bookedBy,
  };
}

interface Move {
  roles: Role[];
  from: string;
  to: string;
  needsStarted?: boolean;
}

const MOVES = new Map<string, Move>([
  ["arrive", { roles: ["reception", "manager"], from: "booked", to: "arrived" }],
  ["finish", { roles: ["practitioner"], from: "arrived", to: "done" }],
  ["cancel", { roles: ["reception", "manager"], from: "booked", to: "cancelled" }],
  ["no-show", { roles: ["reception", "manager"], from: "booked", to: "no-show", needsStarted: true }],
]);

async function findAppointment(db: Db, id: string): Promise<Row> {
  const [row] = await db.select().from(appointments).where(eq(appointments.id, id));
  if (!row) throw new HttpError(404, "No appointment with that id");
  return row;
}

async function assertReferences(db: Db, practitionerId: string, patientId: string): Promise<void> {
  const [p] = await db.select({ id: practitioners.id }).from(practitioners).where(eq(practitioners.id, practitionerId));
  if (!p) throw new HttpError(400, "Unknown practitioner");
  const [q] = await db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
  if (!q) throw new HttpError(400, "Unknown patient");
}

function assertNotPast(start: Date): void {
  if (start.getTime() < Date.now()) throw new HttpError(400, "That time is in the past");
}

/** 409 when the practitioner or the patient already holds an overlapping time. Touching is allowed. */
async function assertFree(
  db: Db,
  slot: { practitionerId: string; patientId: string; start: Date; minutes: number; exceptId?: string },
): Promise<void> {
  const startMs = slot.start.getTime();
  const endMs = startMs + slot.minutes * MINUTE_MS;
  const busy = await db
    .select()
    .from(appointments)
    .where(
      and(
        inArray(appointments.status, HOLDING),
        or(eq(appointments.practitionerId, slot.practitionerId), eq(appointments.patientId, slot.patientId)),
      ),
    );
  for (const other of busy) {
    if (other.id === slot.exceptId) continue;
    const otherStart = other.startsAt.getTime();
    const otherEnd = otherStart + other.minutes * MINUTE_MS;
    if (otherStart < endMs && startMs < otherEnd) {
      const who = other.practitionerId === slot.practitionerId ? "practitioner" : "patient";
      throw new HttpError(409, `The ${who} already has an appointment that overlaps this time`);
    }
  }
}

export function appointmentsRouter(ctx: AppContext): Router {
  const { db } = ctx;
  const router = Router();

  router.get("/", async (req, res) => {
    const { limit, offset } = listPage(req);
    const conditions: SQL[] = [];

    const practitionerId = queryText(req, "practitionerId");
    if (practitionerId) conditions.push(eq(appointments.practitionerId, practitionerId));
    const patientId = queryText(req, "patientId");
    if (patientId) conditions.push(eq(appointments.patientId, patientId));
    const status = queryText(req, "status");
    if (status !== undefined) {
      if (!(APPOINTMENT_STATUSES as readonly string[]).includes(status)) {
        throw new HttpError(400, `status must be one of ${APPOINTMENT_STATUSES.join(", ")}`);
      }
      conditions.push(eq(appointments.status, status));
    }
    const from = queryText(req, "startsAt.gte");
    if (from !== undefined) conditions.push(gte(appointments.startsAt, new Date(zonedDateTime.parse(from))));
    const until = queryText(req, "startsAt.lt");
    if (until !== undefined) conditions.push(lt(appointments.startsAt, new Date(zonedDateTime.parse(until))));

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const items = await db
      .select()
      .from(appointments)
      .where(where)
      .orderBy(asc(appointments.startsAt), asc(appointments.id))
      .limit(limit)
      .offset(offset);
    const [{ total }] = await db.select({ total: count() }).from(appointments).where(where);
    res.json({ items: items.map(toAppointment), total });
  });

  router.get("/:id", async (req, res) => {
    res.json(toAppointment(await findAppointment(db, req.params.id)));
  });

  router.post("/", async (req, res) => {
    const { userId } = requireRole(req, ["reception", "manager"]);
    const body = appointmentInput.parse(req.body ?? {});
    const start = new Date(body.startsAt);
    const row = await ctx.lock(async () => {
      await assertReferences(db, body.practitionerId, body.patientId);
      assertNotPast(start);
      await assertFree(db, { practitionerId: body.practitionerId, patientId: body.patientId, start, minutes: body.minutes });
      const [created] = await db
        .insert(appointments)
        .values({
          id: randomUUID(),
          practitionerId: body.practitionerId,
          patientId: body.patientId,
          startsAt: start,
          minutes: body.minutes,
          reason: body.reason ?? null,
          status: "booked",
          bookedBy: userId,
        })
        .returning();
      return created;
    });
    res.status(201).json(toAppointment(row));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["reception", "manager"]);
    const id = req.params.id;
    const body = appointmentPatch.parse(req.body ?? {});
    const row = await ctx.lock(async () => {
      const current = await findAppointment(db, id);
      if (current.status !== "booked") {
        throw new HttpError(409, `Only a booked appointment can be changed; this one is ${current.status}`);
      }
      const practitionerId = body.practitionerId ?? current.practitionerId;
      const patientId = body.patientId ?? current.patientId;
      const minutes = body.minutes ?? current.minutes;
      const start = body.startsAt !== undefined ? new Date(body.startsAt) : current.startsAt;
      const reason = body.reason !== undefined ? body.reason : current.reason;

      const timeChanged = start.getTime() !== current.startsAt.getTime();
      if (body.practitionerId !== undefined || body.patientId !== undefined) {
        await assertReferences(db, practitionerId, patientId);
      }
      if (timeChanged) assertNotPast(start);
      if (timeChanged || minutes !== current.minutes || practitionerId !== current.practitionerId || patientId !== current.patientId) {
        await assertFree(db, { practitionerId, patientId, start, minutes, exceptId: id });
      }

      const [updated] = await db
        .update(appointments)
        .set({ practitionerId, patientId, startsAt: start, minutes, reason })
        .where(eq(appointments.id, id))
        .returning();
      return updated;
    });
    res.json(toAppointment(row));
  });

  router.post("/:id/:move", async (req, res) => {
    const name = req.params.move;
    const move = MOVES.get(name);
    if (!move) throw new HttpError(404, "No such action on an appointment");
    requireRole(req, move.roles);
    const id = req.params.id;
    const row = await ctx.lock(async () => {
      const current = await findAppointment(db, id);
      if (current.status !== move.from) {
        throw new HttpError(409, `Cannot ${name} an appointment that is ${current.status}`);
      }
      if (move.needsStarted && current.startsAt.getTime() > Date.now()) {
        throw new HttpError(409, "The appointment has not started yet");
      }
      const [updated] = await db
        .update(appointments)
        .set({ status: move.to })
        .where(eq(appointments.id, id))
        .returning();
      return updated;
    });
    res.json(toAppointment(row));
  });

  return router;
}
