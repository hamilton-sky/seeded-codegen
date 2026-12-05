// Hand-written rules for Appointment: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: endsAt. The generated tests assert these fields for presence and type only.
import { and, eq, inArray, or } from "drizzle-orm";
import { appointments, type Appointment } from "../db/appointment-schema.ts";
import { patients } from "../db/patient-schema.ts";
import { practitioners } from "../db/practitioner-schema.ts";
import type { CreateAppointment, UpdateAppointment } from "../shared/appointment.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

/** Statuses that hold a slot: a cancelled appointment or a no-show frees its time. */
const HOLDING = ["booked", "arrived", "done"];

const ms = (v: unknown): number => new Date(v as string).getTime();

function endOf(startsAt: unknown, minutes: number): string {
  return new Date(ms(startsAt) + minutes * 60_000).toISOString();
}

function assertMinutes(minutes: number): void {
  if (![15, 30, 45, 60].includes(minutes)) throw new HttpError(400, "Minutes must be 15, 30, 45 or 60");
}

function assertFuture(startsAt: unknown): void {
  if (ms(startsAt) <= Date.now()) throw new HttpError(400, "An appointment cannot be booked in the past");
}

/** The practitioner and the patient must exist: 400 otherwise, not a database error. */
async function checkPeople(tx: Tx, practitionerId: string, patientId: string): Promise<void> {
  const [p] = await tx.select({ id: practitioners.id }).from(practitioners).where(eq(practitioners.id, practitionerId));
  if (!p) throw new HttpError(400, "Choose a practitioner that exists");
  const [q] = await tx.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId));
  if (!q) throw new HttpError(400, "Choose a patient that exists");
}

/**
 * Refuses a slot that overlaps a holding appointment of the same practitioner or the same patient. Intervals are
 * [start, end): one that starts when the other ends is fine. `exceptId` is the row being moved, so it does not clash with itself.
 * Runs inside the write's transaction, which on PGlite runs one at a time.
 */
async function checkSlot(
  tx: Tx,
  exceptId: string | null,
  practitionerId: string,
  patientId: string,
  startsAt: string,
  minutes: number,
): Promise<void> {
  const start = ms(startsAt);
  const end = start + minutes * 60_000;
  const rows = await tx
    .select()
    .from(appointments)
    .where(
      and(
        inArray(appointments.status, HOLDING),
        or(eq(appointments.practitionerId, practitionerId), eq(appointments.patientId, patientId)),
      ),
    );
  for (const r of rows) {
    if (r.id === exceptId) continue;
    const rs = ms(r.startsAt);
    const re = rs + r.minutes * 60_000;
    if (!(rs < end && start < re)) continue;
    if (r.practitionerId === practitionerId) {
      throw new HttpError(409, "This practitioner already has an appointment at that time");
    }
    if (r.patientId === patientId) {
      throw new HttpError(409, "This patient already has an appointment at that time");
    }
  }
}

/**
 * Runs on POST /appointments after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateAppointment, ctx: HookContext): Promise<CreateAppointment> {
  assertMinutes(input.minutes);
  assertFuture(input.startsAt);
  await checkPeople(ctx.db, input.practitionerId, input.patientId);
  await checkSlot(ctx.db, null, input.practitionerId, input.patientId, input.startsAt, input.minutes);
  // endsAt is server-set (hookSets): the schema strips it from the body, so it is added here.
  return { ...input, endsAt: endOf(input.startsAt, input.minutes) } as CreateAppointment;
}

/**
 * Runs on PATCH /appointments/:id after the body validated, before anything is written, with the current row and the
 * change. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Appointment, change: Change<UpdateAppointment>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  // Only a booked appointment may change: once it is arrived, done, cancelled or a no-show, nothing happens to it.
  if (row.status !== "booked") throw new HttpError(409, "Only a booked appointment can be changed");
  const input = change.input;
  const timeChanged = input.startsAt !== undefined || input.minutes !== undefined;
  const peopleChanged = input.practitionerId !== undefined || input.patientId !== undefined;
  if (!timeChanged && !peopleChanged) return;

  const startsAt = input.startsAt ?? row.startsAt;
  const minutes = input.minutes ?? row.minutes;
  const practitionerId = input.practitionerId ?? row.practitionerId;
  const patientId = input.patientId ?? row.patientId;

  if (timeChanged) {
    assertMinutes(minutes);
    assertFuture(startsAt);
    // Keep the server-set end in step with the new start and length.
    Object.assign(input, { endsAt: endOf(startsAt, minutes) });
  }
  if (peopleChanged) await checkPeople(ctx.db, practitionerId, patientId);
  await checkSlot(ctx.db, row.id, practitionerId, patientId, startsAt, minutes);
}

/**
 * The effect of the transition POST /appointments/:id/no-show (booked -> no-show): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. A no-show is only marked once the
 * start time has passed; a throw here undoes the move too.
 */
export async function noShow(row: Appointment, _before: Appointment, _body: unknown, _ctx: HookContext): Promise<Appointment> {
  if (ms(row.startsAt) > Date.now()) {
    throw new HttpError(409, "A no-show can be marked only once the appointment's start time has passed");
  }
  return row;
}
