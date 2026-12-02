import { Router } from "express";
import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { projects, tasks } from "../db/schema.ts";
import { canMove, taskCreateSchema, taskUpdateSchema, type Task } from "../shared/tasks.ts";
import { badRequest, conflict, notFound, parseBody } from "./errors.ts";

export const taskColumns = {
  id: tasks.id,
  projectId: tasks.projectId,
  title: tasks.title,
  status: tasks.status,
};

async function getTask(db: Db, id: string): Promise<Task> {
  const [row] = await db.select(taskColumns).from(tasks).where(eq(tasks.id, id));
  if (!row) throw notFound(`Task ${id} not found`);
  return row as Task;
}

export function tasksRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json(await db.select(taskColumns).from(tasks).orderBy(asc(tasks.seq)));
  });

  router.post("/", async (req, res) => {
    const body = parseBody(taskCreateSchema, req.body);
    const row = await db.transaction(async (tx) => {
      const [project] = await tx
        .select({ id: projects.id, status: projects.status })
        .from(projects)
        .where(eq(projects.id, body.projectId));
      if (!project) throw badRequest(`projectId: project ${body.projectId} does not exist`);
      if (project.status === "closed") throw conflict("Tasks can't be added to a closed project");
      const [inserted] = await tx
        .insert(tasks)
        .values({ id: randomUUID(), projectId: project.id, title: body.title, status: "todo" })
        .returning(taskColumns);
      return inserted;
    });
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await getTask(db, req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    const body = parseBody(taskUpdateSchema, req.body);
    const task = await getTask(db, req.params.id);
    if (body.status !== undefined && !canMove(task.status, body.status)) {
      throw conflict(`A task can't move from ${task.status} to ${body.status}`);
    }
    const changes: Partial<Pick<Task, "title" | "status">> = {};
    if (body.title !== undefined) changes.title = body.title;
    if (body.status !== undefined) changes.status = body.status;
    if (Object.keys(changes).length === 0) {
      res.json(task);
      return;
    }
    const [row] = await db.update(tasks).set(changes).where(eq(tasks.id, task.id)).returning(taskColumns);
    res.json(row);
  });

  router.delete("/:id", async (req, res) => {
    const task = await getTask(db, req.params.id);
    await db.delete(tasks).where(eq(tasks.id, task.id));
    res.status(204).end();
  });

  return router;
}
