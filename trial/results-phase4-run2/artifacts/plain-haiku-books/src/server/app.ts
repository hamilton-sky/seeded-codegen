import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./errors.ts";
import { booksRouter } from "./books.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db) {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });
  app.use("/books", booksRouter(db));
  app.use("/ui", uiRouter());

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const parseFailure = (err as { type?: unknown })?.type === "entity.parse.failed";
    if (parseFailure) {
      res.status(400).json({ error: "bad request: body is not valid JSON" });
      return;
    }
    const status = (err as { status?: unknown })?.status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      const message = (err as { message?: unknown }).message;
      res.status(status).json({ error: typeof message === "string" ? message : "not found" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
