// Hand-written rules for Appointment: the hooks the generated router calls and the handlers of its custom actions.
// hookSets: endsAt.
import { and, eq, inArray, or } from "drizzle-orm";
import { appointments, type Appointment } from "../db/appointment-schema.ts";
import { patients } from "../db/patient-schema.ts";
import { practitioners } from "../db/practitioner-schema.ts";
import type { CreateAppointment, UpdateAppointment } from "../shared/appointment.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** The only lengths a visit may have. */
const LENGTHS = [15, 30, 45, 60];
/** Statuses that hold a slot. Cancelled and no-show appointments do not. */
const HELD = ["booked", "arrived", "done"];
const MINUTE = 60_000;

/** Milliseconds of a stored or submitted date-time (a string or a Date). */
function ms(v: unknown): number {
  return new Date(v as string | Date).getTime();
}

function iso(t: number): string {
  return new Date(t).toISOString();
}

function checkLength(minutes: number): void {
  if (!LENGTHS.includes(minutes)) throw new HttpError(400, "Length (minutes) must be 15, 30, 45 or 60");
}

/** Refuses an unknown practitioner or patient with 400, before anything is written. */
async function checkParties(ctx: HookContext, practitionerId: string, patientId: string): Promise<void> {
  const [p] = await ctx.db.select({ id: practitioners.id }).from(practitioners).where(eq(practitioners.id, practitionerId));
  if (!p) throw new HttpError(400, "Unknown practitioner");
  const [q] = await ctx.db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
  if (!q) throw new HttpError(400, "Unknown patient");
}

/**
 * 409 when the practitioner or the patient already holds an overlapping slot. Intervals are [start, end): one that
 * ends when the next starts is fine. `exceptId` is the row being moved, which does not clash with itself.
 */
async function assertFree(ctx: HookContext, practitionerId: string, patientId: string, start: number, end: number, exceptId?: string): Promise<void> {
  const held = await ctx.db
    .select()
    .from(appointments)
    .where(and(inArray(appointments.status, HELD), or(eq(appointments.practitionerId, practitionerId), eq(appointments.patientId, patientId))));
  for (const row of held) {
    if (row.id === exceptId) continue;
    const s = ms(row.startsAt);
    const e = row.endsAt ? ms(row.endsAt) : s + row.minutes * MINUTE;
    if (!(s < end && start < e)) continue;
    if (row.practitionerId === practitionerId) throw new HttpError(409, "This practitioner already has an appointment that overlaps this time");
    throw new HttpError(409, "This patient already has an appointment that overlaps this time");
  }
}

/**
 * Runs on POST /appointments after the body validated, before the insert. Refuses a past start, a length that is not
 * 15, 30, 45 or 60, an unknown party and any double booking; sets endsAt from the start and the length.
 */
export async function beforeCreate(input: CreateAppointment, ctx: HookContext): Promise<CreateAppointment> {
  checkLength(input.minutes);
  const start = ms(input.startsAt);
  if (start <= Date.now()) throw new HttpError(400, "Appointment can't be booked in the past");
  await checkParties(ctx, input.practitionerId, input.patientId);
  const end = start + input.minutes * MINUTE;
  await assertFree(ctx, input.practitionerId, input.patientId, start, end);
  return { ...input, endsAt: iso(end) };
}

/**
 * Runs on PATCH or PUT /appointments/:id after the body validated, before anything is written. A real move (a new start,
 * a new length, or another practitioner or patient) is only allowed while the appointment is booked, must keep to the
 * allowed lengths, may not go into the past, and must still be free for both parties. Every write gets endsAt from the
 * start and the length.
 */
export async function beforeUpdate(row: Appointment, change: Change<UpdateAppointment>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const input = change.input;
  const start = input.startsAt !== undefined ? ms(input.startsAt) : ms(row.startsAt);
  const minutes = input.minutes ?? row.minutes;
  const practitionerId = input.practitionerId ?? row.practitionerId;
  const patientId = input.patientId ?? row.patientId;
  const timeChanged = start !== ms(row.startsAt) || minutes !== row.minutes;
  const partyChanged = practitionerId !== row.practitionerId || patientId !== row.patientId;

  if (timeChanged || partyChanged) {
    if (row.status !== "booked") throw new HttpError(409, "Only a booked appointment can be moved or changed");
    checkLength(minutes);
    if (start !== ms(row.startsAt) && start <= Date.now()) {
      throw new HttpError(400, "Appointment can't be moved into the past");
    }
    await checkParties(ctx, practitionerId, patientId);
    await assertFree(ctx, practitionerId, patientId, start, start + minutes * MINUTE, row.id);
  }
  input.endsAt = iso(start + minutes * MINUTE);
}

/**
 * The effect of the transition POST /appointments/:id/no-show (booked -> no-show). Only once the start time has passed;
 * a throw here undoes the move too.
 */
export async function noShow(row: Appointment, before: Appointment, _body: unknown, _ctx: HookContext): Promise<Appointment> {
  if (ms(before.startsAt) > Date.now()) {
    throw new HttpError(409, "An appointment can be marked no-show only once its start time has passed");
  }
  return row;
}
