import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { laptops, licences, licenceSeats, people } from "../db/schema.ts";

/** Columns of a person as the API shows them, with the counts the server computes. */
export const personCols = {
  id: people.id,
  fullName: people.fullName,
  email: people.email,
  department: people.department,
  laptopCount: sql<number>`(select count(*)::int from ${laptops} where ${laptops.assignedToId} = ${people.id})`,
  seatCount: sql<number>`(select count(*)::int from ${licenceSeats} where ${licenceSeats.personId} = ${people.id})`,
};

/** Columns of a licence as the API shows them, with seatsUsed computed. */
export const licenceCols = {
  id: licences.id,
  product: licences.product,
  vendorUrl: licences.vendorUrl,
  seats: licences.seats,
  expiresOn: licences.expiresOn,
  seatsUsed: sql<number>`(select count(*)::int from ${licenceSeats} where ${licenceSeats.licenceId} = ${licences.id})`,
};

export async function loadPerson(db: Db, id: string) {
  const [row] = await db.select(personCols).from(people).where(eq(people.id, id));
  return row ?? null;
}

export async function loadLicence(db: Db, id: string) {
  const [row] = await db.select(licenceCols).from(licences).where(eq(licences.id, id));
  return row ?? null;
}

export async function loadLaptop(db: Db, id: string) {
  const [row] = await db.select().from(laptops).where(eq(laptops.id, id));
  return row ?? null;
}

export async function loadSeat(db: Db, id: string) {
  const [row] = await db.select().from(licenceSeats).where(eq(licenceSeats.id, id));
  return row ?? null;
}
