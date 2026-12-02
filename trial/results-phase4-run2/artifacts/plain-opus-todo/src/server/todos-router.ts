import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, eq } from "drizzle-orm";
import type { ZodType } from "zod";
import type { Database } from "../db/client.ts";
import { todos } from "../db/schema.ts";
import { createTodoSchema, replaceTodoSchema, type Todo } from "../shared/todos.ts";
import { HttpError, zodMessage } from "./http-error.ts";

function parse<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new HttpError(400, zodMessage(result.error));
  return result.data;
}

function toTodo(row: typeof todos.$inferSelect): Todo {
  return { id: row.id, title: row.title, completed: row.completed };
}

const notFound = () => new HttpError(404, "Todo not found");

export function todosRouter(db: Database): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(todos).orderBy(asc(todos.createdAt), asc(todos.id));
    res.json(rows.map(toTodo));
  });

  router.post("/", async (req, res) => {
    const input = parse(createTodoSchema, req.body);
    const [row] = await db
      .insert(todos)
      .values({ id: randomUUID(), title: input.title, completed: input.completed ?? false })
      .returning();
    res.status(201).json(toTodo(row!));
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(todos).where(eq(todos.id, req.params.id));
    if (!row) throw notFound();
    res.json(toTodo(row));
  });

  router.put("/:id", async (req, res) => {
    const input = parse(replaceTodoSchema, req.body);
    const [row] = await db
      .update(todos)
      .set({ title: input.title, completed: input.completed })
      .where(eq(todos.id, req.params.id))
      .returning();
    if (!row) throw notFound();
    res.json(toTodo(row));
  });

  router.delete("/:id", async (req, res) => {
    const deleted = await db.delete(todos).where(eq(todos.id, req.params.id)).returning({ id: todos.id });
    if (deleted.length === 0) throw notFound();
    res.status(204).end();
  });

  return router;
}
