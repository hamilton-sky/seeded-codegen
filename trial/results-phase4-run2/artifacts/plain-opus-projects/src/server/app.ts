import express, { type Express } from "express";
import type { Db } from "../db/client.ts";
import { jsonErrors, jsonNotFound } from "./errors.ts";
import { projectsRouter } from "./projects.ts";
import { tasksRouter } from "./tasks.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());

  app.get("/", (_req, res) => res.redirect("/ui/"));
  app.use("/projects", projectsRouter(db));
  app.use("/tasks", tasksRouter(db));
  app.use("/ui", uiRouter());

  app.use(jsonNotFound);
  app.use(jsonErrors);
  return app;
}
