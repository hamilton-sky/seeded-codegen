import express from "express";
import type { ErrorRequestHandler } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./errors.ts";
import { todosRouter } from "./todos.ts";
import { mountUi } from "./ui.ts";

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const status = (err as { status?: unknown } | undefined)?.status;
  if (typeof status === "number" && status >= 400 && status < 500) {
    // Malformed JSON and similar body problems come through here with a 4xx status.
    const message = status === 400 ? "bad request: malformed JSON body" : String((err as Error).message);
    res.status(status).json({ error: message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "internal error" });
};

export function createApp(db: Db): express.Express {
  const app = express();

  app.use(express.json());
  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });
  app.use("/todos", todosRouter(db));
  mountUi(app);

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });
  app.use(errorHandler);

  return app;
}
