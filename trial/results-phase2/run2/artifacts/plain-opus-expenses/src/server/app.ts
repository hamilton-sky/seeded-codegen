import express from "express";
import type { Db } from "../db/client.ts";
import { costCentresRouter } from "./cost-centres.ts";
import { expensesCsvHandler, expensesRouter } from "./expenses.ts";
import { filesRouter } from "./files.ts";
import { errorHandler, notFound } from "./http.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => res.redirect(302, "/ui/"));
  app.use("/ui", uiRouter());

  app.use("/cost-centres", costCentresRouter(db));
  app.get("/expenses.csv", expensesCsvHandler(db));
  app.use("/expenses", expensesRouter(db));
  app.use("/files", filesRouter(db));

  app.use((req, _res, next) => next(notFound(`No route for ${req.method} ${req.path}`)));
  app.use(errorHandler);
  return app;
}
