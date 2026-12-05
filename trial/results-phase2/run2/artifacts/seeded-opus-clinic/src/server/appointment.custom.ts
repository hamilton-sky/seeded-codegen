// Hand-written rules for Appointment: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: endsAt. The generated tests assert these fields for presence and type only.
import { and, eq, inArray } from "drizzle-orm";
import { appointments, type Appointment } from "../db/appointment-schema.ts";
import { practitioners } from "../db/practitioner-schema.ts";
import { patients } from "../db/patient-schema.ts";
import type { CreateAppointment, UpdateAppointment } from "../shared/appointment.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const LENGTHS = [15, 30, 45, 60];
/** States whose time is taken; cancelled and no-show free it again. */
const HOLDING = ["booked", "arrived", "done"];

function checkMinutes(minutes: number): void {
  if (!LENGTHS.includes(minutes)) throw new HttpError(400, "Length (minutes) must be 15, 30, 45 or 60");
}

function checkNotPast(startsAt: string): void {
  if (Date.parse(startsAt) < Date.now()) throw new HttpError(400, "Starts at can't be in the past");
}

function endOf(startsAt: string, minutes: number): string {
  return new Date(Date.parse(startsAt) + minutes * 60_000).toISOString();
}

async function checkParents(db: Tx, practitionerId: string, patientId: string): Promise<void> {
  const p = await db.select({ id: practitioners.id }).from(practitioners).where(eq(practitioners.id, practitionerId));
  if (p.length === 0) throw new HttpError(400, "Choose a practitioner that exists");
  const q = await db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
  if (q.length === 0) throw new HttpError(400, "Choose a patient that exists");
}

function overlaps(r: Appointment, start: number, end: number, selfId?: string): boolean {
  if (selfId !== undefined && r.id === selfId) return false;
  const s = Date.parse(String(r.startsAt));
  const e = r.endsAt ? Date.parse(String(r.endsAt)) : s + r.minutes * 60_000;
  return s < end && e > start;
}

async function checkFree(db: Tx, practitionerId: string, patientId: string, startsAt: string, minutes: number, selfId?: string): Promise<void> {
  const start = Date.parse(startsAt);
  const end = start + minutes * 60_000;
  const forPractitioner = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.practitionerId, practitionerId), inArray(appointments.status, HOLDING)));
  if (forPractitioner.some((r) => overlaps(r, start, end, selfId))) {
    throw new HttpError(409, "This practitioner already has an appointment at that time");
  }
  const forPatient = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.patientId, patientId), inArray(appointments.status, HOLDING)));
  if (forPatient.some((r) => overlaps(r, start, end, selfId))) {
    throw new HttpError(409, "This patient already has an appointment at that time");
  }
}

/**
 * Runs on POST /appointments after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateAppointment, ctx: HookContext): Promise<CreateAppointment> {
  checkMinutes(input.minutes);
  checkNotPast(input.startsAt);
  await checkParents(ctx.db, input.practitionerId, input.patientId);
  await checkFree(ctx.db, input.practitionerId, input.patientId, input.startsAt, input.minutes);
  return { ...input, endsAt: endOf(input.startsAt, input.minutes) } as CreateAppointment;
}

/**
 * Runs on PATCH /appointments/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Appointment, change: Change<UpdateAppointment>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const input = change.input as UpdateAppointment & { endsAt?: string };
  if (row.status === "done" || row.status === "cancelled" || row.status === "no-show") {
    throw new HttpError(409, `This appointment is ${row.status} and can no longer be changed`);
  }
  const moves =
    input.startsAt !== undefined || input.minutes !== undefined || input.practitionerId !== undefined || input.patientId !== undefined;
  if (!moves) return;
  if (row.status !== "booked") {
    throw new HttpError(409, "Only a booked appointment can be moved");
  }
  const startsAt = input.startsAt ?? String(row.startsAt);
  const minutes = input.minutes ?? row.minutes;
  const practitionerId = input.practitionerId ?? row.practitionerId;
  const patientId = input.patientId ?? row.patientId;
  if (input.minutes !== undefined) checkMinutes(minutes);
  if (input.startsAt !== undefined) checkNotPast(startsAt);
  if (input.practitionerId !== undefined || input.patientId !== undefined) await checkParents(ctx.db, practitionerId, patientId);
  await checkFree(ctx.db, practitionerId, patientId, startsAt, minutes, row.id);
  const endsAt = endOf(startsAt, minutes);
  input.endsAt = endsAt;
  await ctx.db.update(appointments).set({ endsAt } as Partial<Appointment>).where(eq(appointments.id, row.id));
}

/**
 * The effect of the transition POST /appointments/:id/no-show (booked -> no-show): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function noShow(row: Appointment, before: Appointment, _body: unknown, _ctx: HookContext): Promise<Appointment> {
  if (Date.parse(String(before.startsAt)) > Date.now()) {
    throw new HttpError(409, "A patient can be marked as a no-show only once the appointment's start time has passed");
  }
  return row;
}
