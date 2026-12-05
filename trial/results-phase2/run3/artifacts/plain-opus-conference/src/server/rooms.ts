import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { DB } from "../db/client.ts";
import { rooms, sessions } from "../db/schema.ts";
import { roomCreateSchema, roomPatchSchema } from "../shared/rooms.ts";
import type { Room } from "../shared/rooms.ts";
import { conflict, notFound, parseBody, serial } from "./http.ts";

async function findRoom(db: DB, id: string): Promise<Room | undefined> {
  const [row] = await db.select().from(rooms).where(eq(rooms.id, id));
  return row;
}

async function assertNameFree(db: DB, name: string, exceptId?: string) {
  const [taken] = await db
    .select({ id: rooms.id })
    .from(rooms)
    .where(and(sql`lower(${rooms.name}) = lower(${name})`, exceptId ? ne(rooms.id, exceptId) : undefined));
  if (taken) throw conflict(`A room named "${name}" already exists`);
}

export function roomsRouter(db: DB) {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json(await db.select().from(rooms).orderBy(asc(rooms.name)));
  });

  router.post("/", async (req, res) => {
    const room = await serial(async () => {
      const body = parseBody(roomCreateSchema, req.body);
      await assertNameFree(db, body.name);
      const row: Room = { id: randomUUID(), name: body.name, capacity: body.capacity };
      await db.insert(rooms).values(row);
      return row;
    });
    res.status(201).json(room);
  });

  router.get("/:id", async (req, res) => {
    const room = await findRoom(db, req.params.id);
    if (!room) throw notFound("Room not found");
    res.json(room);
  });

  router.patch("/:id", async (req, res) => {
    const room = await serial(async () => {
      const id = req.params.id;
      const existing = await findRoom(db, id);
      if (!existing) throw notFound("Room not found");
      const body = parseBody(roomPatchSchema, req.body);
      if (body.name !== undefined) await assertNameFree(db, body.name, id);
      const next: Room = {
        id,
        name: body.name ?? existing.name,
        capacity: body.capacity ?? existing.capacity,
      };
      await db.update(rooms).set({ name: next.name, capacity: next.capacity }).where(eq(rooms.id, id));
      return next;
    });
    res.json(room);
  });

  router.delete("/:id", async (req, res) => {
    await serial(async () => {
      const id = req.params.id;
      if (!(await findRoom(db, id))) throw notFound("Room not found");
      const [used] = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.roomId, id)).limit(1);
      if (used) throw conflict("This room has sessions and can't be removed");
      await db.delete(rooms).where(eq(rooms.id, id));
    });
    res.status(204).end();
  });

  return router;
}
