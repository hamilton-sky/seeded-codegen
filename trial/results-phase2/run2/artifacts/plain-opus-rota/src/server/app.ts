import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { shiftsRouter } from "./shifts.ts";
import { signupsRouter } from "./signups.ts";
import { uiRouter } from "./ui.ts";
import { volunteersRouter } from "./volunteers.ts";

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.redirect(302, "/ui/");
  });

  app.use("/volunteers", volunteersRouter(db));
  app.use("/shifts", shiftsRouter(db));
  app.use("/signups", signupsRouter(db));
  app.use("/ui", uiRouter());

  app.use((req: Request, res: Response) => {
    res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { status?: number; statusCode?: number; type?: string; message?: string };
    const status = e?.status ?? e?.statusCode;
    if (status && status >= 400 && status < 500) {
      const message = e.type === "entity.parse.failed" ? "The request body is not valid JSON" : (e.message ?? "Bad request");
      res.status(status).json({ error: message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  });

  return app;
}
