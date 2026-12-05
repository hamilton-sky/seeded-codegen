import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { ApiError } from "./http.ts";
import { serveUi } from "./ui.ts";
import { volunteersRouter } from "./routes/volunteers.ts";
import { shiftsRouter } from "./routes/shifts.ts";
import { signupsRouter } from "./routes/signups.ts";

export function createApp(db: Db) {
  const app = express();
  app.use(express.json({ limit: "100kb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/volunteers", volunteersRouter(db));
  app.use("/shifts", shiftsRouter(db));
  app.use("/signups", signupsRouter(db));
  app.use("/ui", serveUi());

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    // Malformed JSON bodies come from express.json() with status 400.
    if (typeof err === "object" && err !== null && "status" in err && err.status === 400) {
      res.status(400).json({ error: "the request body is not valid JSON" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
