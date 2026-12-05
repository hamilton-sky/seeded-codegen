import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { shiftsRouter } from "./shifts.ts";
import { signupsRouter } from "./signups.ts";
import { volunteersRouter } from "./volunteers.ts";

const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

/** The whole HTTP app: the API under /<path>, the built UI under /ui/, JSON for every error. */
export function createApp(db: Db): express.Express {
  const app = express();
  app.use(express.json({ limit: "100kb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/volunteers", volunteersRouter(db));
  app.use("/shifts", shiftsRouter(db));
  app.use("/signups", signupsRouter(db));

  // The built UI. Any path under /ui/ with no file extension is a client route: index.html.
  app.use("/ui", express.static(webDir, { index: "index.html" }));
  app.use("/ui", (req: Request, res: Response, next: NextFunction) => {
    const index = join(webDir, "index.html");
    if (extname(req.path) !== "" || !existsSync(index)) return next();
    res.sendFile(index);
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { status?: unknown; expose?: unknown; message?: unknown; code?: unknown };
    if (typeof e.status === "number" && e.status >= 400 && e.status < 500 && e.expose === true) {
      res.status(e.status).json({ error: String(e.message) });
      return;
    }
    if (e.code === "23505") {
      res.status(409).json({ error: "that is already taken" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
