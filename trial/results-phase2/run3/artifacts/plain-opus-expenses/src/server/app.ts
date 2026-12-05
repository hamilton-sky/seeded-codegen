import express from "express";
import type { Db } from "../db/index.ts";
import { costCentresRouter } from "./costCentres.ts";
import { expensesCsvHandler, expensesRouter } from "./expenses.ts";
import { filesRouter } from "./files.ts";
import { errorHandler } from "./http.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.redirect(302, "/ui/");
  });

  app.use("/cost-centres", costCentresRouter(db));
  app.get("/expenses.csv", expensesCsvHandler(db));
  app.use("/expenses", expensesRouter(db));
  app.use("/files", filesRouter(db));
  app.use("/ui", uiRouter());

  app.use((req, res) => {
    res.status(404).json({ error: `Nothing at ${req.method} ${req.path}` });
  });
  app.use(errorHandler);
  return app;
}
