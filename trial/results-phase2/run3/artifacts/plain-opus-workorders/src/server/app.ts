import express from "express";
import type { ErrorRequestHandler } from "express";
import type { Db } from "../db/client.ts";
import { commentsRouter } from "./comments.ts";
import { filesRouter } from "./files.ts";
import { HttpError } from "./http.ts";
import { locationsRouter } from "./locations.ts";
import { uiRouter } from "./ui.ts";
import { workOrdersRouter } from "./workOrders.ts";

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = (err ?? {}) as { type?: string; status?: number; statusCode?: number; message?: string };
  if (e.type === "entity.parse.failed") {
    res.status(400).json({ error: "The body is not valid JSON" });
    return;
  }
  const status = e.status ?? e.statusCode;
  if (typeof status === "number" && status >= 400 && status < 500) {
    res.status(status).json({ error: e.message || "Bad request" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server" });
};

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");

  app.get("/", (_req, res) => {
    res.redirect(302, "/ui/");
  });

  app.use(express.json({ limit: "1mb" }));
  app.use("/locations", locationsRouter(db));
  app.use("/work-orders", workOrdersRouter(db));
  app.use("/comments", commentsRouter(db));
  app.use("/files", filesRouter(db));
  app.use("/ui", uiRouter());

  app.use((req, res) => {
    res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
  });
  app.use(errorHandler);
  return app;
}
