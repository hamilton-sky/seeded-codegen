// Hand-written rules for Appointment: the hooks the generated router calls and the handlers of its custom actions.
// hookSets: endsAt. The generated tests assert these fields for presence and type only.
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { Appointment } from "../db/appointment-schema.ts";
import { appointments } from "../db/appointment-schema.ts";
import { practitioners } from "../db/practitioner-schema.ts";
import { patients } from "../db/patient-schema.ts";
import type { CreateAppointment, UpdateAppointment } from "../shared/appointment.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const LENGTHS = [15, 30, 45, 60];
/** Statuses that hold a slot: cancelled appointments and no-shows free their time. */
const HOLDING = ["booked", "arrived", "done"];

function toIso(v: unknown): string {
  return v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString();
}

function checkLength(minutes: number): void {
  if (!LENGTHS.includes(minutes)) throw new HttpError(400, "Length (minutes) must be 15, 30, 45 or 60");
}

function checkNotPast(startsAt: string): void {
  if (Date.parse(startsAt) < Date.now()) throw new HttpError(400, "Starts at can't be in the past");
}

function endOf(startsAt: string, minutes: number): string {
  return new Date(Date.parse(startsAt) + minutes * 60_000).toISOString();
}

async function checkExists(db: Tx, practitionerId: string, patientId: string): Promise<void> {
  const p = await db.select({ id: practitioners.id }).from(practitioners).where(eq(practitioners.id, practitionerId));
  if (p.length === 0) throw new HttpError(400, "Choose a practitioner that exists");
  const q = await db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
  if (q.length === 0) throw new HttpError(400, "Choose a patient that exists");
}

async function checkOverlap(db: Tx, practitionerId: string, patientId: string, start: string, end: string, selfId?: string): Promise<void> {
  const overlaps = (col: typeof appointments.practitionerId | typeof appointments.patientId, value: string) =>
    db
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          eq(col, value),
          inArray(appointments.status, HOLDING),
          sql`${appointments.startsAt}::timestamptz < ${end}::timestamptz`,
          sql`${appointments.endsAt}::timestamptz > ${start}::timestamptz`,
          selfId === undefined ? undefined : ne(appointments.id, selfId),
        ),
      )
      .limit(1);
  if ((await overlaps(appointments.practitionerId, practitionerId)).length > 0) {
    throw new HttpError(409, "This practitioner already has an appointment at that time");
  }
  if ((await overlaps(appointments.patientId, patientId)).length > 0) {
    throw new HttpError(409, "This patient already has an appointment at that time");
  }
}

export async function beforeCreate(input: CreateAppointment, ctx: HookContext): Promise<CreateAppointment> {
  checkLength(input.minutes);
  const start = toIso(input.startsAt);
  checkNotPast(start);
  await checkExists(ctx.db, input.practitionerId, input.patientId);
  const end = endOf(start, input.minutes);
  await checkOverlap(ctx.db, input.practitionerId, input.patientId, start, end);
  return { ...input, endsAt: end } as CreateAppointment;
}

export async function beforeUpdate(row: Appointment, change: Change<UpdateAppointment>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const input = change.input as UpdateAppointment & { endsAt?: string };
  if (row.status !== "booked") {
    throw new HttpError(409, "Only a booked appointment can be changed");
  }
  const minutes = input.minutes ?? row.minutes;
  checkLength(minutes);
  const start = input.startsAt !== undefined ? toIso(input.startsAt) : toIso(row.startsAt);
  if (input.startsAt !== undefined) checkNotPast(start);
  const practitionerId = input.practitionerId ?? row.practitionerId;
  const patientId = input.patientId ?? row.patientId;
  if (input.practitionerId !== undefined || input.patientId !== undefined) await checkExists(ctx.db, practitionerId, patientId);
  const end = endOf(start, minutes);
  await checkOverlap(ctx.db, practitionerId, patientId, start, end, row.id);
  input.endsAt = end;
  await ctx.db.update(appointments).set({ endsAt: end } as Partial<Appointment>).where(eq(appointments.id, row.id));
}

/** booked -> no-show: only once the appointment's start time has passed. */
export async function noShow(row: Appointment, before: Appointment, _body: unknown, _ctx: HookContext): Promise<Appointment> {
  if (Date.parse(toIso(before.startsAt)) > Date.now()) {
    throw new HttpError(409, "A patient can only be marked a no-show once the appointment has started");
  }
  return row;
}
