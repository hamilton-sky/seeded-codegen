// Hand-written rules for Licence: the seat count can't go below the seats in use.
import { count, eq } from "drizzle-orm";
import type { Licence } from "../db/licence-schema.ts";
import { licenceSeats } from "../db/licence-seat-schema.ts";
import type { UpdateLicence } from "../shared/licence.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

export async function beforeUpdate(row: Licence, change: Change<UpdateLicence>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const seats = change.input.seats;
  if (seats === undefined) return;
  const rows = await ctx.db.select({ n: count() }).from(licenceSeats).where(eq(licenceSeats.licenceId, row.id));
  const n = Number(rows[0]?.n ?? 0);
  if (seats < n) {
    throw new HttpError(409, `${n} seats are in use: the seat count can't be lower than that`);
  }
}
