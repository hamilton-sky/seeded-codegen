import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import type { Db } from "../db/client.ts";
import { costCentresRouter } from "./cost-centres.ts";
import { exportExpensesCsv, expensesRouter } from "./expenses.ts";
import { filesRouter } from "./files.ts";
import { HttpError } from "./http.ts";

const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

function uiRouter() {
  const router = express.Router();
  router.use(express.static(webDir, { index: false }));
  // Client routes: any GET under /ui without a file extension gets index.html.
  router.use((req, res, next) => {
    const indexFile = join(webDir, "index.html");
    if ((req.method !== "GET" && req.method !== "HEAD") || extname(req.path) !== "" || !existsSync(indexFile)) {
      next();
      return;
    }
    res.sendFile(indexFile);
  });
  return router;
}

function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = err as { status?: unknown; code?: unknown; message?: unknown; type?: unknown };
  if (e.code === "23505") {
    res.status(409).json({ error: "That value is already taken" });
    return;
  }
  if (typeof e.status === "number" && e.status >= 400 && e.status < 500) {
    const message = e.type === "entity.parse.failed" ? "The body is not valid JSON" : String(e.message ?? "Bad request");
    res.status(e.status).json({ error: message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong" });
}

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });
  app.use(express.json({ limit: "100kb" }));
  app.use("/cost-centres", costCentresRouter(db));
  app.get("/expenses.csv", exportExpensesCsv(db));
  app.use("/expenses", expensesRouter(db));
  app.use("/files", filesRouter(db));
  app.use("/ui", uiRouter());
  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  app.use(errorHandler);
  return app;
}
