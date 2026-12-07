// Hand-written rules for Licence: the seat count may not go below the seats in use.
import { count, eq } from "drizzle-orm";
import type { Licence } from "../db/licence-schema.ts";
import { licenceSeats } from "../db/licence-seat-schema.ts";
import type { UpdateLicence } from "../shared/licence.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

export async function beforeUpdate(row: Licence, change: Change<UpdateLicence>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const seats = (change.input as { seats?: number }).seats;
  if (typeof seats !== "number") return;
  const [r] = await ctx.db.select({ n: count() }).from(licenceSeats).where(eq(licenceSeats.licenceId, row.id));
  const used = Number(r?.n ?? 0);
  if (seats < used) {
    throw new HttpError(409, `This licence has ${used} seats in use: the seat count can't be lower than that`);
  }
}
