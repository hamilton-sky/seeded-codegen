import express from "express";
import type { Express, NextFunction, Request, Response } from "express";
import type { Db } from "../db/client.ts";
import { commentsRouter } from "./comments.ts";
import { filesRouter } from "./files.ts";
import { HttpError } from "./http.ts";
import { locationsRouter } from "./locations.ts";
import { mountUi } from "./ui.ts";
import { workOrdersRouter } from "./work-orders.ts";

export function createApp(db: Db, webDir: string): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/locations", locationsRouter(db));
  app.use("/work-orders", workOrdersRouter(db));
  app.use("/comments", commentsRouter(db));
  app.use("/files", filesRouter(db));

  mountUi(app, webDir);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const status =
      typeof err === "object" && err !== null && "status" in err && typeof err.status === "number"
        ? err.status
        : 500;
    if (status >= 400 && status < 500) {
      res.status(status).json({ error: err instanceof Error ? err.message : "Bad request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong on the server" });
  });

  return app;
}
