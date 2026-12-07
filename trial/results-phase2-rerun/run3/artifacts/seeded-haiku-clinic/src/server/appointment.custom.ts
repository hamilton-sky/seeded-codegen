// Hand-written rules for Appointment: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: endsAt. The generated tests assert these fields for presence and type only.
import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { appointments, type Appointment } from "../db/appointment-schema.ts";
import { patients } from "../db/patient-schema.ts";
import { practitioners } from "../db/practitioner-schema.ts";
import type { CreateAppointment, UpdateAppointment } from "../shared/appointment.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** The lengths a visit may take, in minutes. */
const LENGTHS = [15, 30, 45, 60];
/** The states in which an appointment holds its time (cancelled and no-show do not). */
const HOLDING = ["booked", "arrived", "done"];

function checkLength(minutes: number): void {
  if (!LENGTHS.includes(minutes)) throw new HttpError(400, "Length (minutes) must be 15, 30, 45 or 60");
}

function checkNotPast(startsAt: string): void {
  if (new Date(startsAt).getTime() < Date.now()) throw new HttpError(400, "An appointment can't be booked in the past");
}

function endOf(startsAt: string, minutes: number): string {
  return new Date(new Date(startsAt).getTime() + minutes * 60_000).toISOString();
}

async function checkParties(practitionerId: string, patientId: string, ctx: HookContext): Promise<void> {
  const [p] = await ctx.db.select({ id: practitioners.id }).from(practitioners).where(eq(practitioners.id, practitionerId));
  if (!p) throw new HttpError(400, "Unknown practitioner");
  const [pt] = await ctx.db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
  if (!pt) throw new HttpError(400, "Unknown patient");
}

/**
 * Refuses (409) when the practitioner or the patient already holds an overlapping appointment. Intervals are [start, end):
 * one that ends when the next starts is fine. The end is computed from the stored start and length, so it does not
 * depend on the stored endsAt. PGlite runs transactions one at a time, so the check holds when the write follows it.
 */
async function checkFree(
  practitionerId: string,
  patientId: string,
  startsAt: string,
  endsAt: string,
  selfId: string | undefined,
  ctx: HookContext,
): Promise<void> {
  const [clash] = await ctx.db
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        inArray(appointments.status, HOLDING),
        or(eq(appointments.practitionerId, practitionerId), eq(appointments.patientId, patientId)),
        sql`${appointments.startsAt} < ${endsAt}::timestamptz`,
        sql`${appointments.startsAt} + ${appointments.minutes} * interval '1 minute' > ${startsAt}::timestamptz`,
        selfId === undefined ? undefined : ne(appointments.id, selfId),
      ),
    )
    .limit(1);
  if (clash) throw new HttpError(409, "This practitioner or patient already has an appointment that overlaps this time");
}

/**
 * Runs on POST /appointments after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateAppointment, ctx: HookContext): Promise<CreateAppointment> {
  checkLength(input.minutes);
  checkNotPast(input.startsAt);
  await checkParties(input.practitionerId, input.patientId, ctx);
  const endsAt = endOf(input.startsAt, input.minutes);
  await checkFree(input.practitionerId, input.patientId, input.startsAt, endsAt, undefined, ctx);
  return { ...input, endsAt } as CreateAppointment;
}

/**
 * Runs on PATCH /appointments/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Appointment, change: Change<UpdateAppointment>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (row.status !== "booked") throw new HttpError(409, "Only a booked appointment can be changed");

  const input = change.input as UpdateAppointment & { endsAt?: string };
  const startsAt = input.startsAt ?? row.startsAt;
  const minutes = input.minutes ?? row.minutes;
  const practitionerId = input.practitionerId ?? row.practitionerId;
  const patientId = input.patientId ?? row.patientId;

  checkLength(minutes);
  if (input.startsAt !== undefined) checkNotPast(input.startsAt);
  if (input.practitionerId !== undefined || input.patientId !== undefined) {
    await checkParties(practitionerId, patientId, ctx);
  }
  const endsAt = endOf(startsAt, minutes);
  await checkFree(practitionerId, patientId, startsAt, endsAt, row.id, ctx);
  input.endsAt = endsAt;
}

/**
 * The effect of the transition POST /appointments/:id/no-show (booked -> no-show): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function noShow(row: Appointment, _before: Appointment, _body: unknown, _ctx: HookContext): Promise<Appointment> {
  if (new Date(row.startsAt).getTime() > Date.now()) {
    throw new HttpError(409, "A patient can be marked no-show only after the appointment's start time has passed");
  }
  return row;
}
