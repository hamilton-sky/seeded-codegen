// Hand-written rules for Licence: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import { count, eq } from "drizzle-orm";
import type { Licence } from "../db/licence-schema.ts";
import { licenceSeats } from "../db/licence-seat-schema.ts";
import type { UpdateLicence } from "../shared/licence.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/**
 * Runs on PATCH /licences/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Licence, change: Change<UpdateLicence>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const seats = change.input.seats;
  if (seats === undefined) return;
  // The seat count may not go below the seats in use.
  const [counted] = await ctx.db.select({ n: count() }).from(licenceSeats).where(eq(licenceSeats.licenceId, row.id));
  const n = Number(counted?.n ?? 0);
  if (seats < n) throw new HttpError(409, `Seats can't go below the ${n} in use`);
}
