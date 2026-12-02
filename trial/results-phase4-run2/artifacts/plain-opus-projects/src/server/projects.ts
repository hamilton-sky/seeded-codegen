import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { projects, tasks } from "../db/schema.ts";
import { projectCreateSchema, type Project } from "../shared/projects.ts";
import { conflict, notFound, parseBody } from "./errors.ts";
import { taskColumns } from "./tasks.ts";

export const projectColumns = {
  id: projects.id,
  name: projects.name,
  status: projects.status,
};

export async function findProject(db: Db, id: string): Promise<Project | undefined> {
  const [row] = await db.select(projectColumns).from(projects).where(eq(projects.id, id));
  return row as Project | undefined;
}

async function getProject(db: Db, id: string): Promise<Project> {
  const project = await findProject(db, id);
  if (!project) throw notFound(`Project ${id} not found`);
  return project;
}

export function projectsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const rows = await db.select(projectColumns).from(projects).orderBy(asc(projects.seq));
    res.json(rows);
  });

  router.post("/", async (req, res) => {
    const body = parseBody(projectCreateSchema, req.body);
    const [row] = await db
      .insert(projects)
      .values({ id: randomUUID(), name: body.name, status: "open" })
      .returning(projectColumns);
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await getProject(db, req.params.id));
  });

  router.get("/:id/tasks", async (req, res) => {
    const project = await getProject(db, req.params.id);
    const rows = await db
      .select(taskColumns)
      .from(tasks)
      .where(eq(tasks.projectId, project.id))
      .orderBy(asc(tasks.seq));
    res.json(rows);
  });

  router.delete("/:id", async (req, res) => {
    await db.transaction(async (tx) => {
      const project = await getProject(tx as unknown as Db, req.params.id);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(tasks)
        .where(eq(tasks.projectId, project.id));
      if (count > 0) throw conflict("A project that has tasks can't be deleted");
      await tx.delete(projects).where(eq(projects.id, project.id));
    });
    res.status(204).end();
  });

  router.post("/:id/close", async (req, res) => {
    const row = await db.transaction(async (tx) => {
      const project = await getProject(tx as unknown as Db, req.params.id);
      if (project.status === "closed") throw conflict("Project is already closed");
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(tasks)
        .where(and(eq(tasks.projectId, project.id), ne(tasks.status, "done")));
      if (count > 0) throw conflict("A project can only be closed once all its tasks are done");
      const [updated] = await tx
        .update(projects)
        .set({ status: "closed" })
        .where(eq(projects.id, project.id))
        .returning(projectColumns);
      return updated;
    });
    res.json(row);
  });

  router.post("/:id/reopen", async (req, res) => {
    const project = await getProject(db, req.params.id);
    if (project.status !== "closed") throw conflict("Project is already open");
    const [row] = await db
      .update(projects)
      .set({ status: "open" })
      .where(eq(projects.id, project.id))
      .returning(projectColumns);
    res.json(row);
  });

  return router;
}
