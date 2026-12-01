import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { todos } from "../db/schema.ts";
import { createTodoSchema, replaceTodoSchema } from "../shared/todos.ts";
import { HttpError, zodMessage } from "./errors.ts";

const NOT_FOUND = "Todo not found";

export function todosRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(todos).orderBy(asc(todos.seq));
    res.json(rows.map(({ seq: _seq, ...todo }) => todo));
  });

  router.post("/", async (req, res) => {
    const parsed = createTodoSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, zodMessage(parsed.error));
    const [row] = await db
      .insert(todos)
      .values({ id: randomUUID(), title: parsed.data.title, completed: parsed.data.completed })
      .returning({ id: todos.id, title: todos.title, completed: todos.completed });
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db
      .select({ id: todos.id, title: todos.title, completed: todos.completed })
      .from(todos)
      .where(eq(todos.id, req.params.id));
    if (!row) throw new HttpError(404, NOT_FOUND);
    res.json(row);
  });

  router.put("/:id", async (req, res) => {
    const parsed = replaceTodoSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, zodMessage(parsed.error));
    const [row] = await db
      .update(todos)
      .set({ title: parsed.data.title, completed: parsed.data.completed })
      .where(eq(todos.id, req.params.id))
      .returning({ id: todos.id, title: todos.title, completed: todos.completed });
    if (!row) throw new HttpError(404, NOT_FOUND);
    res.json(row);
  });

  router.delete("/:id", async (req, res) => {
    const [row] = await db.delete(todos).where(eq(todos.id, req.params.id)).returning({ id: todos.id });
    if (!row) throw new HttpError(404, NOT_FOUND);
    res.status(204).end();
  });

  return router;
}
