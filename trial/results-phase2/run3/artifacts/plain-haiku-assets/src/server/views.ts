import type { laptops, licences, licenceSeats, people } from "../db/schema.ts";

export type PersonRow = typeof people.$inferSelect;
export type LaptopRow = typeof laptops.$inferSelect;
export type LicenceRow = typeof licences.$inferSelect;
export type SeatRow = typeof licenceSeats.$inferSelect;

export function personView(r: PersonRow, laptopCount: number, seatCount: number) {
  return {
    id: r.id,
    fullName: r.fullName,
    email: r.email,
    department: r.department,
    laptopCount,
    seatCount,
  };
}

export function laptopView(r: LaptopRow) {
  return {
    id: r.id,
    serial: r.serial,
    model: r.model,
    purchasedOn: r.purchasedOn,
    warrantyEnds: r.warrantyEnds,
    assignedToId: r.assignedToId,
    status: r.status,
  };
}

export function licenceView(r: LicenceRow, seatsUsed: number) {
  return {
    id: r.id,
    product: r.product,
    vendorUrl: r.vendorUrl,
    seats: r.seats,
    expiresOn: r.expiresOn,
    seatsUsed,
  };
}

export function seatView(r: SeatRow) {
  return { id: r.id, licenceId: r.licenceId, personId: r.personId };
}
