import express, { type ErrorRequestHandler, type Express } from "express";
import type { Database } from "../db/client.ts";
import { HttpError } from "./http-error.ts";
import { todosRouter } from "./todos-router.ts";
import { webRouter } from "./web.ts";

export function createApp(db: Database): Express {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/todos", todosRouter(db));
  app.use("/ui", webRouter());

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const status = typeof err?.status === "number" ? err.status : typeof err?.statusCode === "number" ? err.statusCode : 500;
    if (status >= 400 && status < 500) {
      const message = err?.type === "entity.parse.failed" ? "Request body is not valid JSON" : String(err?.message ?? "Bad request");
      res.status(status).json({ error: message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  };
  app.use(onError);

  return app;
}
