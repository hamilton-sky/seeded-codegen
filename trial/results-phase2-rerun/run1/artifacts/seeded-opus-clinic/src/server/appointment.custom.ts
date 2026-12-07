// Hand-written rules for Appointment: the hooks the generated router calls and the handlers of its custom actions.
// hookSets: endsAt. The generated tests assert these fields for presence and type only.
//
// Rules kept here (the spec cannot say them):
// - a length is 15, 30, 45 or 60 minutes, nothing else (400);
// - nobody books in the past (400);
// - the practitioner and the patient must exist (400);
// - endsAt = startsAt + minutes, set by the server;
// - no double booking per practitioner and per patient; cancelled and no-show rows free their time; touching is fine (409);
// - time and length change only while booked; nothing changes once done, cancelled or a no-show (409);
// - a no-show only once the start time has passed (409).
import { and, eq, gt, inArray, lt, ne } from "drizzle-orm";
import { appointments, type Appointment } from "../db/appointment-schema.ts";
import { practitioners } from "../db/practitioner-schema.ts";
import { patients } from "../db/patient-schema.ts";
import type { CreateAppointment, UpdateAppointment } from "../shared/appointment.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const LENGTHS = [15, 30, 45, 60];
const HOLDING = ["booked", "arrived", "done"];
const FINAL = ["done", "cancelled", "no-show"];

function checkMinutes(minutes: number): void {
  if (!LENGTHS.includes(minutes)) throw new HttpError(400, "Length (minutes) must be 15, 30, 45 or 60");
}

function toMs(v: unknown): number {
  return v instanceof Date ? v.getTime() : Date.parse(String(v));
}

function checkNotPast(startsAt: unknown): void {
  if (toMs(startsAt) < Date.now()) throw new HttpError(400, "Starts at can't be in the past");
}

function endOf(startsAt: unknown, minutes: number): string {
  return new Date(toMs(startsAt) + minutes * 60_000).toISOString();
}

async function checkRefs(db: Tx, practitionerId: string, patientId: string): Promise<void> {
  const p = await db.select({ id: practitioners.id }).from(practitioners).where(eq(practitioners.id, practitionerId)).limit(1);
  if (p.length === 0) throw new HttpError(400, "Choose a practitioner that exists");
  const q = await db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId)).limit(1);
  if (q.length === 0) throw new HttpError(400, "Choose a patient that exists");
}

async function checkOverlap(
  db: Tx,
  slot: { practitionerId: string; patientId: string; startsAt: string; endsAt: string },
  selfId?: string,
): Promise<void> {
  const base = (scope: ReturnType<typeof eq>) => {
    const conds = [
      scope,
      inArray(appointments.status, HOLDING),
      lt(appointments.startsAt, slot.endsAt as never),
      gt(appointments.endsAt, slot.startsAt as never),
    ];
    if (selfId !== undefined) conds.push(ne(appointments.id, selfId));
    return and(...conds);
  };
  const byPractitioner = await db.select({ id: appointments.id }).from(appointments)
    .where(base(eq(appointments.practitionerId, slot.practitionerId))).limit(1);
  if (byPractitioner.length > 0) throw new HttpError(409, "This practitioner already has an appointment at that time");
  const byPatient = await db.select({ id: appointments.id }).from(appointments)
    .where(base(eq(appointments.patientId, slot.patientId))).limit(1);
  if (byPatient.length > 0) throw new HttpError(409, "This patient already has an appointment at that time");
}

/** Checks the booking and works out endsAt. */
export async function beforeCreate(input: CreateAppointment, ctx: HookContext): Promise<CreateAppointment> {
  checkMinutes(input.minutes);
  checkNotPast(input.startsAt);
  await checkRefs(ctx.db, input.practitionerId, input.patientId);
  const startsAt = new Date(toMs(input.startsAt)).toISOString();
  const endsAt = endOf(startsAt, input.minutes);
  await checkOverlap(ctx.db, { practitionerId: input.practitionerId, patientId: input.patientId, startsAt, endsAt });
  return { ...input, endsAt } as CreateAppointment;
}

/** Refuses changes the rules forbid, checks the new slot and keeps endsAt in step. */
export async function beforeUpdate(row: Appointment, change: Change<UpdateAppointment>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const input = change.input;
  if (FINAL.includes(row.status)) {
    throw new HttpError(409, `This appointment is ${row.status} and can no longer be changed`);
  }
  const timeChanged = input.startsAt !== undefined || input.minutes !== undefined;
  const whoChanged = input.practitionerId !== undefined || input.patientId !== undefined;
  if ((timeChanged || whoChanged) && row.status !== "booked") {
    throw new HttpError(409, "Only a booked appointment can be moved or have its length changed");
  }
  if (input.minutes !== undefined) checkMinutes(input.minutes);
  if (input.startsAt !== undefined) checkNotPast(input.startsAt);
  if (!timeChanged && !whoChanged) return;

  const practitionerId = input.practitionerId ?? row.practitionerId;
  const patientId = input.patientId ?? row.patientId;
  if (whoChanged) await checkRefs(ctx.db, practitionerId, patientId);
  const startsAt = new Date(toMs(input.startsAt ?? row.startsAt)).toISOString();
  const minutes = input.minutes ?? row.minutes;
  const endsAt = endOf(startsAt, minutes);
  await checkOverlap(ctx.db, { practitionerId, patientId, startsAt, endsAt }, row.id);
  // endsAt is server-set: store it now, in the same transaction as the write that follows.
  await ctx.db.update(appointments).set({ endsAt } as never).where(eq(appointments.id, row.id));
}

/** A no-show only once the appointment's start time has passed. */
export async function noShow(row: Appointment, before: Appointment, _body: unknown, _ctx: HookContext): Promise<Appointment> {
  if (toMs(before.startsAt) > Date.now()) {
    throw new HttpError(409, "A patient can only be marked as a no-show once the appointment's start time has passed");
  }
  return row;
}
