import express from "express";
import type { ErrorRequestHandler, Express } from "express";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { costCentresRouter } from "./cost-centres.ts";
import { expensesCsv, expensesRouter } from "./expenses.ts";
import { filesRouter } from "./files.ts";
import { HttpError, formatZodError } from "./http.ts";
import { uiRouter } from "./ui.ts";

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (res.headersSent) return;
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: formatZodError(err) });
    return;
  }
  const status = typeof err?.status === "number" ? err.status : typeof err?.statusCode === "number" ? err.statusCode : 500;
  if (status >= 400 && status < 500) {
    const message = err?.type === "entity.parse.failed" ? "The request body is not valid JSON" : String(err?.message || "Bad request");
    res.status(status).json({ error: message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server" });
};

export function createApp(db: Db): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.redirect(302, "/ui/");
  });

  app.get("/expenses.csv", expensesCsv(db));
  app.use("/cost-centres", costCentresRouter(db));
  app.use("/expenses", expensesRouter(db));
  app.use("/files", filesRouter(db));
  app.use("/ui", uiRouter());

  app.use((req, res) => {
    res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
  });
  app.use(errorHandler);
  return app;
}
