import express, { type Express } from "express";
import type { Db } from "../db/client.ts";
import { errorHandler, notFound } from "./errors.ts";
import { todosRouter } from "./todos.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db): Express {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => res.redirect("/ui/"));
  app.use("/todos", todosRouter(db));
  app.use("/ui", uiRouter());

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
