import { count } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { laptops, licenceSeats } from "../db/schema.ts";

export async function laptopsPerPerson(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .select({ personId: laptops.assignedToId, n: count() })
    .from(laptops)
    .groupBy(laptops.assignedToId);
  const out = new Map<string, number>();
  for (const r of rows) if (r.personId) out.set(r.personId, r.n);
  return out;
}

export async function seatsPerPerson(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .select({ personId: licenceSeats.personId, n: count() })
    .from(licenceSeats)
    .groupBy(licenceSeats.personId);
  return new Map(rows.map((r): [string, number] => [r.personId, r.n]));
}

export async function seatsPerLicence(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .select({ licenceId: licenceSeats.licenceId, n: count() })
    .from(licenceSeats)
    .groupBy(licenceSeats.licenceId);
  return new Map(rows.map((r): [string, number] => [r.licenceId, r.n]));
}
