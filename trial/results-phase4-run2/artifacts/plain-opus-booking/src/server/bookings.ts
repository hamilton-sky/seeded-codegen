import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, gt, lt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { bookings, rooms } from "../db/schema.ts";
import { bookingCreateSchema } from "../shared/bookings.ts";
import { badRequest, conflict, notFound, parseBody } from "./errors.ts";

export function bookingsRouter(db: Db, lock: <T>(task: () => Promise<T>) => Promise<T>) {
  const router = Router();

  async function findBooking(id: string) {
    const [booking] = await db.select().from(bookings).where(eq(bookings.id, id));
    if (!booking) throw notFound("Booking not found");
    return booking;
  }

  router.get("/", async (_req, res) => {
    res.json(await db.select().from(bookings).orderBy(asc(bookings.start), asc(bookings.id)));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(bookingCreateSchema, req.body);
    const booking = await lock(async () => {
      const [room] = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, input.roomId));
      if (!room) throw badRequest("Room does not exist");
      const [clash] = await db
        .select({ id: bookings.id })
        .from(bookings)
        .where(
          and(
            eq(bookings.roomId, input.roomId),
            eq(bookings.status, "active"),
            lt(bookings.start, input.end),
            gt(bookings.end, input.start),
          ),
        )
        .limit(1);
      if (clash) throw conflict("The room is already booked for part of that time");
      const [created] = await db
        .insert(bookings)
        .values({
          id: randomUUID(),
          roomId: input.roomId,
          start: input.start,
          end: input.end,
          status: "active",
        })
        .returning();
      return created;
    });
    res.status(201).json(booking);
  });

  router.get("/:id", async (req, res) => {
    res.json(await findBooking(req.params.id));
  });

  router.post("/:id/cancel", async (req, res) => {
    const booking = await lock(async () => {
      const current = await findBooking(req.params.id);
      if (current.status === "cancelled") throw conflict("This booking is already cancelled");
      const [updated] = await db
        .update(bookings)
        .set({ status: "cancelled" })
        .where(eq(bookings.id, current.id))
        .returning();
      return updated;
    });
    res.json(booking);
  });

  return router;
}
