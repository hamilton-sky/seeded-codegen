import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { contactsRouter } from "./contacts.ts";
import { uiRouter } from "./ui.ts";

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });
  app.get("/ui", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/contacts", contactsRouter(db));
  app.use("/ui", uiRouter());

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const httpError = err as { status?: number; statusCode?: number; type?: string } | null;
    const status = httpError?.status ?? httpError?.statusCode;
    if (httpError?.type === "entity.parse.failed") {
      res.status(400).json({ error: "bad request: body is not valid JSON" });
      return;
    }
    if (status === 413) {
      res.status(413).json({ error: "request body too large" });
      return;
    }
    if (status !== undefined && status >= 400 && status < 500) {
      res.status(status).json({ error: "bad request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
