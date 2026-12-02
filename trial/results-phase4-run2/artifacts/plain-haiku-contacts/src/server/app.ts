import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { contactsRouter } from "./contacts.ts";
import { mountWeb } from "./web.ts";

export function createApp(db: Db) {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  mountWeb(app);
  app.use("/contacts", contactsRouter(db));

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  // Every error is JSON with an `error` message.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const e = err as { status?: unknown; message?: unknown } | undefined;
    const status = typeof e?.status === "number" && e.status >= 400 && e.status < 600 ? e.status : 500;
    if (status >= 500) {
      console.error(err);
      res.status(500).json({ error: "internal error" });
      return;
    }
    const message = typeof e?.message === "string" && e.message ? e.message : "bad request";
    res.status(status).json({ error: status === 400 ? `bad request: ${message}` : message });
  });

  return app;
}
