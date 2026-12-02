import { randomUUID } from "node:crypto";
import { Router } from "express";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { bookings, rooms } from "../db/schema.ts";
import { roomInput } from "../shared/rooms.ts";
import { parseBody, HttpError } from "./http.ts";
import { findRoom } from "./lookup.ts";

export function roomsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json(await db.select().from(rooms));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(roomInput, req.body);
    const room = { id: randomUUID(), name: input.name };
    await db.insert(rooms).values(room);
    res.status(201).json(room);
  });

  router.get("/:id", async (req, res) => {
    res.json(await findRoom(db, req.params.id));
  });

  router.delete("/:id", async (req, res) => {
    const room = await findRoom(db, req.params.id);
    // Any booking, active or cancelled, keeps the room.
    const used = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(eq(bookings.roomId, room.id))
      .limit(1);
    if (used.length > 0) {
      throw new HttpError(409, "room has bookings and cannot be deleted");
    }
    await db.delete(rooms).where(eq(rooms.id, room.id));
    res.status(204).end();
  });

  router.get("/:id/bookings", async (req, res) => {
    const room = await findRoom(db, req.params.id);
    res.json(await db.select().from(bookings).where(eq(bookings.roomId, room.id)));
  });

  return router;
}
