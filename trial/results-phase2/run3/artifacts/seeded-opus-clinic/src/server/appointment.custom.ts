// Hand-written rules for Appointment: the hooks the generated router calls and the handlers of its custom actions.
// hookSets: endsAt. The generated tests assert these fields for presence and type only.
import { and, eq, gt, inArray, lt, ne } from "drizzle-orm";
import type { Appointment } from "../db/appointment-schema.ts";
import { appointments } from "../db/appointment-schema.ts";
import { practitioners } from "../db/practitioner-schema.ts";
import { patients } from "../db/patient-schema.ts";
import type { CreateAppointment, UpdateAppointment } from "../shared/appointment.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** The lengths an appointment may have, in minutes. */
const LENGTHS = [15, 30, 45, 60];
/** The states that hold a slot; cancelled and no-show free it again. */
const HOLDING = ["booked", "arrived", "done"];

function iso(v: unknown): string {
  return new Date(v as string | Date).toISOString();
}

function checkMinutes(minutes: number): void {
  if (!LENGTHS.includes(minutes)) throw new HttpError(400, "Length (minutes) must be 15, 30, 45 or 60");
}

function checkNotPast(startsAt: string): void {
  if (Date.parse(startsAt) < Date.now()) throw new HttpError(400, "Starts at can't be in the past");
}

function endOf(startsAt: string, minutes: number): string {
  return new Date(Date.parse(startsAt) + minutes * 60_000).toISOString();
}

async function checkParents(practitionerId: string, patientId: string, ctx: HookContext): Promise<void> {
  const p = await ctx.db.select({ id: practitioners.id }).from(practitioners).where(eq(practitioners.id, practitionerId));
  if (p.length === 0) throw new HttpError(400, "Choose a practitioner that exists");
  const q = await ctx.db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
  if (q.length === 0) throw new HttpError(400, "Choose a patient that exists");
}

/** No practitioner and no patient may hold two overlapping slots ([start, end): touching is fine). */
async function checkOverlap(
  slot: { practitionerId: string; patientId: string; startsAt: string; endsAt: string },
  selfId: string | undefined,
  ctx: HookContext,
): Promise<void> {
  const base = [
    inArray(appointments.status, HOLDING),
    lt(appointments.startsAt, slot.endsAt),
    gt(appointments.endsAt, slot.startsAt),
  ];
  if (selfId !== undefined) base.push(ne(appointments.id, selfId));
  const byPractitioner = await ctx.db
    .select({ id: appointments.id })
    .from(appointments)
    .where(and(eq(appointments.practitionerId, slot.practitionerId), ...base))
    .limit(1);
  if (byPractitioner.length > 0) throw new HttpError(409, "This practitioner already has an appointment at that time");
  const byPatient = await ctx.db
    .select({ id: appointments.id })
    .from(appointments)
    .where(and(eq(appointments.patientId, slot.patientId), ...base))
    .limit(1);
  if (byPatient.length > 0) throw new HttpError(409, "This patient already has an appointment at that time");
}

/** POST /appointments: a real length, not in the past, the parents exist, no double booking; works out endsAt. */
export async function beforeCreate(input: CreateAppointment, ctx: HookContext): Promise<CreateAppointment> {
  checkMinutes(input.minutes);
  const startsAt = iso(input.startsAt);
  checkNotPast(startsAt);
  await checkParents(input.practitionerId, input.patientId, ctx);
  const endsAt = endOf(startsAt, input.minutes);
  await checkOverlap({ practitionerId: input.practitionerId, patientId: input.patientId, startsAt, endsAt }, undefined, ctx);
  return { ...input, endsAt } as CreateAppointment;
}

/**
 * PATCH /appointments/:id: nothing changes once an appointment is done, cancelled or a no-show; its time, length,
 * practitioner and patient change only while it is booked, still without a double booking. Keeps endsAt in step.
 */
export async function beforeUpdate(row: Appointment, change: Change<UpdateAppointment>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const input = change.input;
  if (row.status !== "booked" && row.status !== "arrived") {
    throw new HttpError(409, `An appointment that is ${row.status} can't be changed`);
  }
  const moves =
    input.startsAt !== undefined || input.minutes !== undefined || input.practitionerId !== undefined || input.patientId !== undefined;
  if (!moves) return;
  if (row.status !== "booked") {
    throw new HttpError(409, "An appointment's time, length, practitioner and patient can only change while it is booked");
  }
  const minutes = input.minutes ?? row.minutes;
  checkMinutes(minutes);
  const startsAt = input.startsAt !== undefined ? iso(input.startsAt) : iso(row.startsAt);
  if (input.startsAt !== undefined) checkNotPast(startsAt);
  const practitionerId = input.practitionerId ?? row.practitionerId;
  const patientId = input.patientId ?? row.patientId;
  if (input.practitionerId !== undefined || input.patientId !== undefined) await checkParents(practitionerId, patientId, ctx);
  const endsAt = endOf(startsAt, minutes);
  await checkOverlap({ practitionerId, patientId, startsAt, endsAt }, row.id, ctx);
  await ctx.db.update(appointments).set({ endsAt } as Partial<Appointment>).where(eq(appointments.id, row.id));
}

/** POST /appointments/:id/no-show: only once the appointment's start time has passed. */
export async function noShow(row: Appointment, before: Appointment, _body: unknown, _ctx: HookContext): Promise<Appointment> {
  if (Date.parse(iso(before.startsAt)) > Date.now()) {
    throw new HttpError(409, "A patient can only be marked a no-show once the appointment has started");
  }
  return row;
}
