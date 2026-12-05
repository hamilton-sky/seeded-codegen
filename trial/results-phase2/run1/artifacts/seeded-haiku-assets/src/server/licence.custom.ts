// Hand-written rules for Licence: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit.
import { count, eq } from "drizzle-orm";
import type { Licence } from "../db/licence-schema.ts";
import { licenceSeats } from "../db/licence-seat-schema.ts";
import type { UpdateLicence } from "../shared/licence.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** Runs on PATCH /licences/:id: the seat count may not go below the seats already in use. */
export async function beforeUpdate(row: Licence, change: Change<UpdateLicence>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const seats = change.input.seats;
  if (seats === undefined) return;
  const rows = await ctx.db.select({ n: count() }).from(licenceSeats).where(eq(licenceSeats.licenceId, row.id));
  const used = Number(rows[0]?.n ?? 0);
  if (seats < used) throw new HttpError(409, `Seats can't go below the ${used} in use`);
}
