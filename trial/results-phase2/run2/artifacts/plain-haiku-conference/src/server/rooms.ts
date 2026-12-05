import { Router } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { rooms } from "../db/schema.ts";
import { roomCreateSchema, roomUpdateSchema } from "../shared/rooms.ts";
import { conflict, notFound, parseBody } from "./errors.ts";
import { loadSessions, paginate, parsePaging, toRoom } from "./data.ts";
import { exclusive } from "./lock.ts";

export function roomsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const paging = parsePaging(req.query, null);
    const rows = await db.select().from(rooms).orderBy(rooms.name);
    res.json(paginate(rows.map(toRoom), paging));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(roomCreateSchema, req.body);
    const created = await exclusive(async () => {
      const existing = await db.select().from(rooms);
      if (existing.some((r) => r.name === input.name)) {
        throw conflict("a room with that name already exists");
      }
      const [row] = await db
        .insert(rooms)
        .values({ id: randomUUID(), name: input.name, capacity: input.capacity })
        .returning();
      return row;
    });
    res.status(201).json(toRoom(created));
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(rooms).where(eq(rooms.id, req.params.id));
    if (!row) throw notFound("room not found");
    res.json(toRoom(row));
  });

  router.patch("/:id", async (req, res) => {
    const id = req.params.id;
    const input = parseBody(roomUpdateSchema, req.body);
    const updated = await exclusive(async () => {
      const [current] = await db.select().from(rooms).where(eq(rooms.id, id));
      if (!current) throw notFound("room not found");
      if (input.name !== undefined) {
        const existing = await db.select().from(rooms);
        if (existing.some((r) => r.id !== id && r.name === input.name)) {
          throw conflict("a room with that name already exists");
        }
      }
      const [row] = await db
        .update(rooms)
        .set({ name: input.name ?? current.name, capacity: input.capacity ?? current.capacity })
        .where(eq(rooms.id, id))
        .returning();
      return row;
    });
    res.json(toRoom(updated));
  });

  router.delete("/:id", async (req, res) => {
    const id = req.params.id;
    await exclusive(async () => {
      const [current] = await db.select().from(rooms).where(eq(rooms.id, id));
      if (!current) throw notFound("room not found");
      const all = await loadSessions(db);
      if (all.some((s) => s.roomId === id)) {
        throw conflict("the room has sessions and cannot be removed");
      }
      await db.delete(rooms).where(eq(rooms.id, id));
    });
    res.status(204).end();
  });

  return router;
}
