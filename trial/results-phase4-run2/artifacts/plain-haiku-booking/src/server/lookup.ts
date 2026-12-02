import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { bookings, rooms } from "../db/schema.ts";
import { HttpError } from "./http.ts";

export async function findRoom(db: Db, id: string) {
  const [room] = await db.select().from(rooms).where(eq(rooms.id, id));
  if (!room) throw new HttpError(404, "room not found");
  return room;
}

export async function findBooking(db: Db, id: string) {
  const [booking] = await db.select().from(bookings).where(eq(bookings.id, id));
  if (!booking) throw new HttpError(404, "booking not found");
  return booking;
}
