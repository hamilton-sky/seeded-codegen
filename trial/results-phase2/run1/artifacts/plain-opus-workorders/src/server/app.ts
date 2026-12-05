import express, { type ErrorRequestHandler } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { locationsRouter } from "./locations.ts";
import { workOrdersRouter } from "./workOrders.ts";
import { commentsRouter } from "./comments.ts";
import { filesRouter } from "./files.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.set("query parser", "simple");

  app.get("/", (_req, res) => res.redirect(302, "/ui/"));
  app.use("/ui", uiRouter());

  app.use(express.json({ limit: "1mb" }));
  app.use("/locations", locationsRouter(db));
  app.use("/work-orders", workOrdersRouter(db));
  app.use("/comments", commentsRouter(db));
  app.use("/files", filesRouter(db));

  app.use((req, res) => {
    res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const status = typeof err?.status === "number" ? err.status : typeof err?.statusCode === "number" ? err.statusCode : 500;
    if (status >= 400 && status < 500) {
      const message = err?.type === "entity.parse.failed" ? "The body is not valid JSON" : String(err?.message ?? "Bad request");
      res.status(status).json({ error: message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong on the server" });
  };
  app.use(onError);
  return app;
}
