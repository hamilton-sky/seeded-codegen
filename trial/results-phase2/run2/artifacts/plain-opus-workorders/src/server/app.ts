import express, { type NextFunction, type Request, type Response } from "express";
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
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => res.redirect(302, "/ui/"));
  app.use("/locations", locationsRouter(db));
  app.use("/work-orders", workOrdersRouter(db));
  app.use("/comments", commentsRouter(db));
  app.use("/files", filesRouter(db));
  app.use("/ui", uiRouter());

  app.use((req, res) => {
    res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { type?: string; status?: number; message?: string };
    if (e?.type === "entity.parse.failed") {
      res.status(400).json({ error: "The body is not valid JSON" });
      return;
    }
    if (typeof e?.status === "number" && e.status >= 400 && e.status < 500) {
      res.status(e.status).json({ error: e.message ?? "Bad request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong on the server" });
  });

  return app;
}
