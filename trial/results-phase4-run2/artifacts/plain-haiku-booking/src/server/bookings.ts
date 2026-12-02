import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, eq, gt, lt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { bookings, rooms } from "../db/schema.ts";
import { bookingInput } from "../shared/bookings.ts";
import { parseBody, HttpError } from "./http.ts";
import { findBooking } from "./lookup.ts";

export function bookingsRouter(db: Db): Router {
  const router = Router();

  // Creating and cancelling run one at a time, so two requests can't both
  // pass the overlap check for the same dates.
  let queue: Promise<unknown> = Promise.resolve();
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task);
    queue = run.catch(() => undefined);
    return run;
  }

  router.get("/", async (_req, res) => {
    res.json(await db.select().from(bookings));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(bookingInput, req.body);
    const booking = await serial(async () => {
      const [room] = await db.select().from(rooms).where(eq(rooms.id, input.roomId));
      if (!room) throw new HttpError(400, "room does not exist");

      // Two bookings overlap when one starts before the other ends.
      const clash = await db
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
      if (clash.length > 0) {
        throw new HttpError(409, "room is already booked for these dates");
      }

      const row = {
        id: randomUUID(),
        roomId: input.roomId,
        start: input.start,
        end: input.end,
        status: "active",
      };
      await db.insert(bookings).values(row);
      return row;
    });
    res.status(201).json(booking);
  });

  router.get("/:id", async (req, res) => {
    res.json(await findBooking(db, req.params.id));
  });

  router.post("/:id/cancel", async (req, res) => {
    const cancelled = await serial(async () => {
      const booking = await findBooking(db, req.params.id);
      if (booking.status === "cancelled") {
        throw new HttpError(409, "booking is already cancelled");
      }
      await db
        .update(bookings)
        .set({ status: "cancelled" })
        .where(eq(bookings.id, booking.id));
      return { ...booking, status: "cancelled" };
    });
    res.json(cancelled);
  });

  return router;
}
