import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { bookings, rooms } from "../db/schema.ts";
import { roomCreateSchema } from "../shared/rooms.ts";
import { conflict, notFound, parseBody } from "./errors.ts";

export function roomsRouter(db: Db, lock: <T>(task: () => Promise<T>) => Promise<T>) {
  const router = Router();

  async function findRoom(id: string) {
    const [room] = await db.select().from(rooms).where(eq(rooms.id, id));
    if (!room) throw notFound("Room not found");
    return room;
  }

  router.get("/", async (_req, res) => {
    res.json(await db.select().from(rooms).orderBy(asc(rooms.name), asc(rooms.id)));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(roomCreateSchema, req.body);
    const [room] = await db
      .insert(rooms)
      .values({ id: randomUUID(), name: input.name })
      .returning();
    res.status(201).json(room);
  });

  router.get("/:id", async (req, res) => {
    res.json(await findRoom(req.params.id));
  });

  router.get("/:id/bookings", async (req, res) => {
    const room = await findRoom(req.params.id);
    res.json(
      await db
        .select()
        .from(bookings)
        .where(eq(bookings.roomId, room.id))
        .orderBy(asc(bookings.start), asc(bookings.id)),
    );
  });

  router.delete("/:id", async (req, res) => {
    await lock(async () => {
      const room = await findRoom(req.params.id);
      const [booking] = await db
        .select({ id: bookings.id })
        .from(bookings)
        .where(eq(bookings.roomId, room.id))
        .limit(1);
      if (booking) throw conflict("This room has bookings and can't be deleted");
      await db.delete(rooms).where(eq(rooms.id, room.id));
    });
    res.status(204).end();
  });

  return router;
}
