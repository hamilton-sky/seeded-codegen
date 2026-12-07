// Hand-written rules for Appointment: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: endsAt. The generated tests assert these fields for presence and type only.
import { and, eq, gt, inArray, lt, ne } from "drizzle-orm";
import { appointments, type Appointment } from "../db/appointment-schema.ts";
import { patients } from "../db/patient-schema.ts";
import { practitioners } from "../db/practitioner-schema.ts";
import type { CreateAppointment, UpdateAppointment } from "../shared/appointment.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** Statuses that hold a slot. Cancelled and no-show appointments free their time. */
const HOLDING = ["booked", "arrived", "done"];

function endOf(startsAt: string, minutes: number): string {
  return new Date(Date.parse(startsAt) + minutes * 60_000).toISOString();
}

function assertNotPast(startsAt: string): void {
  if (Date.parse(startsAt) < Date.now()) throw new HttpError(400, "An appointment cannot start in the past");
}

async function assertRefs(ctx: HookContext, practitionerId: string, patientId: string): Promise<void> {
  const [p] = await ctx.db.select({ id: practitioners.id }).from(practitioners).where(eq(practitioners.id, practitionerId)).limit(1);
  if (!p) throw new HttpError(400, "Choose a practitioner that exists");
  const [q] = await ctx.db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId)).limit(1);
  if (!q) throw new HttpError(400, "Choose a patient that exists");
}

/** Refuses a slot that overlaps a holding appointment of the same practitioner or the same patient. */
async function assertFree(
  ctx: HookContext,
  s: { practitionerId: string; patientId: string; startsAt: string; endsAt: string; exceptId?: string },
): Promise<void> {
  const overlapping = (column: typeof appointments.practitionerId | typeof appointments.patientId, value: string) =>
    and(
      eq(column, value),
      inArray(appointments.status, HOLDING),
      lt(appointments.startsAt, s.endsAt),
      gt(appointments.endsAt, s.startsAt),
      s.exceptId ? ne(appointments.id, s.exceptId) : undefined,
    );

  const [busyPractitioner] = await ctx.db
    .select({ id: appointments.id })
    .from(appointments)
    .where(overlapping(appointments.practitionerId, s.practitionerId))
    .limit(1);
  if (busyPractitioner) throw new HttpError(409, "This practitioner already has an appointment at that time");

  const [busyPatient] = await ctx.db
    .select({ id: appointments.id })
    .from(appointments)
    .where(overlapping(appointments.patientId, s.patientId))
    .limit(1);
  if (busyPatient) throw new HttpError(409, "This patient already has an appointment at that time");
}

/**
 * Runs on POST /appointments after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateAppointment, ctx: HookContext): Promise<CreateAppointment> {
  assertNotPast(input.startsAt);
  await assertRefs(ctx, input.practitionerId, input.patientId);
  const endsAt = endOf(input.startsAt, input.minutes);
  await assertFree(ctx, { practitionerId: input.practitionerId, patientId: input.patientId, startsAt: input.startsAt, endsAt });
  // endsAt is server-set: it is stored with the row, never taken from the body.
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
  const input = change.input;

  if (row.status !== "booked") throw new HttpError(409, "Only a booked appointment can be changed");

  const touchesSlot =
    change.op === "replace" ||
    input.startsAt !== undefined ||
    input.minutes !== undefined ||
    input.practitionerId !== undefined ||
    input.patientId !== undefined;
  if (!touchesSlot) return;

  const startsAt = input.startsAt ?? row.startsAt;
  const minutes = input.minutes ?? row.minutes;
  const practitionerId = input.practitionerId ?? row.practitionerId;
  const patientId = input.patientId ?? row.patientId;

  if (input.startsAt !== undefined && Date.parse(input.startsAt) !== Date.parse(row.startsAt)) {
    assertNotPast(input.startsAt);
  }
  await assertRefs(ctx, practitionerId, patientId);

  const endsAt = endOf(startsAt, minutes);
  await assertFree(ctx, { practitionerId, patientId, startsAt, endsAt, exceptId: row.id });

  // endsAt is server-set: the write stores the recomputed end along with the change.
  (input as { endsAt?: string }).endsAt = endsAt;
}

/**
 * The effect of the transition POST /appointments/:id/no-show (booked -> no-show): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function noShow(row: Appointment, _before: Appointment, _body: unknown, _ctx: HookContext): Promise<Appointment> {
  if (Date.parse(row.startsAt) > Date.now()) {
    throw new HttpError(409, "A no-show can be marked only once the appointment's start time has passed");
  }
  return row;
}
