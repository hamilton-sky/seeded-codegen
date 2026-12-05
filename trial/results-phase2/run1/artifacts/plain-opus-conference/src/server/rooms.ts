import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { rooms, sessions, type RoomRow } from "../db/schema.ts";
import { roomCreateSchema, roomUpdateSchema, type Room } from "../shared/rooms.ts";
import { conflict, notFound, parseBody } from "./http.ts";
import type { Ctx } from "./context.ts";

const toJson = (r: RoomRow): Room => ({ id: r.id, name: r.name, capacity: r.capacity });

export async function getRoom(ctx: Ctx, id: string): Promise<Room> {
  const [row] = await ctx.db.select().from(rooms).where(eq(rooms.id, id));
  if (!row) throw notFound(`Room ${id} not found`);
  return toJson(row);
}

async function assertNameFree(ctx: Ctx, name: string, exceptId?: string) {
  const cond = sql`lower(${rooms.name}) = lower(${name})`;
  const [hit] = await ctx.db
    .select({ id: rooms.id })
    .from(rooms)
    .where(exceptId ? and(cond, ne(rooms.id, exceptId)) : cond);
  if (hit) throw conflict(`A room named ${name} already exists`);
}

export function roomsRouter(ctx: Ctx) {
  const r = Router();

  r.get("/", async (_req, res) => {
    const rows = await ctx.db.select().from(rooms).orderBy(asc(rooms.name), asc(rooms.id));
    res.json(rows.map(toJson));
  });

  r.post("/", async (req, res) => {
    const input = parseBody(roomCreateSchema, req.body);
    const out = await ctx.lock.run(async () => {
      await assertNameFree(ctx, input.name);
      const id = randomUUID();
      await ctx.db.insert(rooms).values({ id, name: input.name, capacity: input.capacity });
      return getRoom(ctx, id);
    });
    res.status(201).json(out);
  });

  r.get("/:id", async (req, res) => {
    res.json(await getRoom(ctx, req.params.id));
  });

  r.patch("/:id", async (req, res) => {
    const id = req.params.id;
    await getRoom(ctx, id);
    const input = parseBody(roomUpdateSchema, req.body);
    const out = await ctx.lock.run(async () => {
      await getRoom(ctx, id);
      if (input.name !== undefined) await assertNameFree(ctx, input.name, id);
      const patch: Partial<RoomRow> = {};
      if (input.name !== undefined) patch.name = input.name;
      if (input.capacity !== undefined) patch.capacity = input.capacity;
      if (Object.keys(patch).length) await ctx.db.update(rooms).set(patch).where(eq(rooms.id, id));
      return getRoom(ctx, id);
    });
    res.json(out);
  });

  r.delete("/:id", async (req, res) => {
    const id = req.params.id;
    await ctx.lock.run(async () => {
      await getRoom(ctx, id);
      const [used] = await ctx.db
        .select({ n: sql<number>`count(*)::int` })
        .from(sessions)
        .where(eq(sessions.roomId, id));
      if (used && Number(used.n) > 0) {
        throw conflict(`This room has ${used.n} session(s) and can't be removed`);
      }
      await ctx.db.delete(rooms).where(eq(rooms.id, id));
    });
    res.status(204).end();
  });

  return r;
}
