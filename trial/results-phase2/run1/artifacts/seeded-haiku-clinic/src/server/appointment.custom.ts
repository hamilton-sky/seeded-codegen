// Hand-written rules for Appointment: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: endsAt. The generated tests assert these fields for presence and type only.
import { and, eq, inArray, ne, or } from "drizzle-orm";
import { appointments, type Appointment } from "../db/appointment-schema.ts";
import { patients } from "../db/patient-schema.ts";
import { practitioners } from "../db/practitioner-schema.ts";
import type { CreateAppointment, UpdateAppointment } from "../shared/appointment.ts";
import { normalizeDateTime } from "../shared/kinds.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

const MINUTE = 60_000;
const LENGTHS = [15, 30, 45, 60];
/** Statuses that hold a slot: a cancelled appointment or a no-show frees its time. */
const HOLDING = ["booked", "arrived", "done"];

function ms(v: unknown): number {
  return new Date(v as string).getTime();
}

function endOf(startsAt: unknown, minutes: number): string {
  return normalizeDateTime(new Date(ms(startsAt) + minutes * MINUTE).toISOString());
}

function checkLength(minutes: number): void {
  if (!LENGTHS.includes(minutes)) throw new HttpError(400, "Length (minutes) must be 15, 30, 45 or 60");
}

function checkNotPast(startsAt: unknown): void {
  if (ms(startsAt) < Date.now()) throw new HttpError(400, "Starts at can't be in the past");
}

/**
 * Checks that the practitioner and the patient exist and that neither has a holding appointment overlapping
 * [startsAt, startsAt + minutes). One appointment may start the minute the last one ends. `selfId` is the row
 * being changed, which must not count against itself.
 */
async function checkParties(
  ctx: HookContext,
  practitionerId: string,
  patientId: string,
  startsAt: unknown,
  minutes: number,
  selfId?: string,
): Promise<void> {
  const [p] = await ctx.db.select({ id: practitioners.id }).from(practitioners).where(eq(practitioners.id, practitionerId));
  if (!p) throw new HttpError(400, "Choose a practitioner that exists");
  const [q] = await ctx.db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
  if (!q) throw new HttpError(400, "Choose a patient that exists");

  const start = ms(startsAt);
  const end = start + minutes * MINUTE;
  const rows = await ctx.db
    .select()
    .from(appointments)
    .where(
      and(
        inArray(appointments.status, HOLDING),
        or(eq(appointments.practitionerId, practitionerId), eq(appointments.patientId, patientId)),
        selfId === undefined ? undefined : ne(appointments.id, selfId),
      ),
    );
  for (const r of rows) {
    const rs = ms(r.startsAt);
    const re = rs + r.minutes * MINUTE;
    if (!(start < re && rs < end)) continue;
    if (r.practitionerId === practitionerId) {
      throw new HttpError(409, "This practitioner already has an appointment that overlaps this time");
    }
    if (r.patientId === patientId) {
      throw new HttpError(409, "This patient already has an appointment that overlaps this time");
    }
  }
}

/**
 * Runs on POST /appointments after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateAppointment, ctx: HookContext): Promise<CreateAppointment> {
  checkLength(input.minutes);
  checkNotPast(input.startsAt);
  await checkParties(ctx, input.practitionerId, input.patientId, input.startsAt, input.minutes);
  // endsAt is server-set: the schema strips it from the body, so the hook sets it here.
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
  if (row.status !== "booked") {
    throw new HttpError(409, "Only a booked appointment can be changed");
  }
  const input = change.input as UpdateAppointment & { endsAt?: string };
  const touchesTime =
    input.startsAt !== undefined || input.minutes !== undefined || input.practitionerId !== undefined || input.patientId !== undefined;
  if (!touchesTime) return;

  const startsAt = input.startsAt ?? row.startsAt;
  const minutes = input.minutes ?? row.minutes;
  const practitionerId = input.practitionerId ?? row.practitionerId;
  const patientId = input.patientId ?? row.patientId;

  if (input.startsAt !== undefined && ms(input.startsAt) !== ms(row.startsAt)) checkNotPast(input.startsAt);
  if (input.minutes !== undefined) checkLength(input.minutes);
  await checkParties(ctx, practitionerId, patientId, startsAt, minutes, row.id);

  // endsAt is server-set: keep it in step with the time and length being written.
  input.endsAt = endOf(startsAt, minutes);
}

/**
 * The effect of the transition POST /appointments/:id/no-show (booked -> no-show): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function noShow(row: Appointment, _before: Appointment, _body: unknown, _ctx: HookContext): Promise<Appointment> {
  if (ms(row.startsAt) > Date.now()) {
    throw new HttpError(409, "A patient can only be marked no-show once the appointment's start time has passed");
  }
  return row;
}
