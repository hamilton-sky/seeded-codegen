import express from "express";
import type { Db } from "../db/client.ts";
import { contractsRouter } from "./contracts.ts";
import { errorHandler } from "./errors.ts";
import { filesRouter } from "./files.ts";
import { suppliersRouter } from "./suppliers.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => res.redirect(302, "/ui/"));
  app.use("/suppliers", suppliersRouter(db));
  app.use("/contracts", contractsRouter(db));
  app.use("/files", filesRouter(db));
  app.use("/ui", uiRouter());

  app.use((req, res) => {
    res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
  });
  app.use(errorHandler);
  return app;
}
