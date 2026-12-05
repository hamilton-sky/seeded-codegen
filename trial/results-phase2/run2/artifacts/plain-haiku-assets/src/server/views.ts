import { sql } from "drizzle-orm";
import { laptops, licences, licenceSeats, people } from "../db/schema.ts";

// Server-computed counts. The subqueries name the outer table directly.
const laptopsOfPerson = sql<number>`(select count(*)::int from laptops l where l.assigned_to_id = people.id)`.mapWith(Number);
const seatsOfPerson = sql<number>`(select count(*)::int from licence_seats s where s.person_id = people.id)`.mapWith(Number);
const seatsOfLicence = sql<number>`(select count(*)::int from licence_seats s where s.licence_id = licences.id)`.mapWith(Number);

export const personColumns = {
  id: people.id,
  fullName: people.fullName,
  email: people.email,
  department: people.department,
  laptopCount: laptopsOfPerson,
  seatCount: seatsOfPerson,
};

// Dates are read as text (YYYY-MM-DD) so the driver never hands back a Date object.
const dateText = (column: typeof laptops.purchasedOn) => sql<string>`to_char(${column}, 'YYYY-MM-DD')`;
const optionalDateText = (column: typeof licences.expiresOn) =>
  sql<string | null>`to_char(${column}, 'YYYY-MM-DD')`;

export const laptopColumns = {
  id: laptops.id,
  serial: laptops.serial,
  model: laptops.model,
  purchasedOn: dateText(laptops.purchasedOn),
  warrantyEnds: dateText(laptops.warrantyEnds),
  assignedToId: laptops.assignedToId,
  status: laptops.status,
};

export const licenceColumns = {
  id: licences.id,
  product: licences.product,
  vendorUrl: licences.vendorUrl,
  seats: licences.seats,
  expiresOn: optionalDateText(licences.expiresOn),
  seatsUsed: seatsOfLicence,
};

export const seatColumns = {
  id: licenceSeats.id,
  licenceId: licenceSeats.licenceId,
  personId: licenceSeats.personId,
};
