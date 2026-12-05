import { and, count, eq, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { laptops, licenceSeats, licences, people } from "../db/schema.ts";
import type { Laptop, LaptopStatus } from "../shared/laptops.ts";

export const personColumns = {
  id: people.id,
  fullName: people.fullName,
  email: people.email,
  department: people.department,
  laptopCount: sql<number>`(select count(*)::int from laptops l where l.assigned_to_id = "people"."id")`.as(
    "laptop_count",
  ),
  seatCount: sql<number>`(select count(*)::int from licence_seats s where s.person_id = "people"."id")`.as(
    "seat_count",
  ),
};

export const laptopColumns = {
  id: laptops.id,
  serial: laptops.serial,
  model: laptops.model,
  purchasedOn: laptops.purchasedOn,
  warrantyEnds: laptops.warrantyEnds,
  assignedToId: laptops.assignedToId,
  status: laptops.status,
};

export const licenceColumns = {
  id: licences.id,
  product: licences.product,
  vendorUrl: licences.vendorUrl,
  seats: licences.seats,
  expiresOn: licences.expiresOn,
  seatsUsed: sql<number>`(select count(*)::int from licence_seats s where s.licence_id = "licences"."id")`.as(
    "seats_used",
  ),
};

export const seatColumns = {
  id: licenceSeats.id,
  licenceId: licenceSeats.licenceId,
  personId: licenceSeats.personId,
};

export async function findPerson(db: Db, id: string) {
  const [row] = await db.select(personColumns).from(people).where(eq(people.id, id));
  return row;
}

export async function findLaptop(db: Db, id: string): Promise<Laptop | undefined> {
  const [row] = await db.select(laptopColumns).from(laptops).where(eq(laptops.id, id));
  return row ? { ...row, status: row.status as LaptopStatus } : undefined;
}

export async function findLicence(db: Db, id: string) {
  const [row] = await db.select(licenceColumns).from(licences).where(eq(licences.id, id));
  return row;
}

/** How many laptops a person has, leaving out one laptop if given. */
export async function laptopsHeld(db: Db, personId: string, except?: string): Promise<number> {
  const where = except
    ? and(eq(laptops.assignedToId, personId), ne(laptops.id, except))
    : eq(laptops.assignedToId, personId);
  const [row] = await db.select({ n: count() }).from(laptops).where(where);
  return row?.n ?? 0;
}

export const MAX_LAPTOPS = 2;
