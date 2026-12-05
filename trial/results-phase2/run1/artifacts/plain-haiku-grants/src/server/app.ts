import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";
import { organisationsRouter } from "./organisations.ts";
import { reviewersRouter } from "./reviewers.ts";
import { proposalsRouter } from "./proposals.ts";
import { reviewsRouter } from "./reviews.ts";

const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

export function createApp(db: Db): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/organisations", organisationsRouter(db));
  app.use("/reviewers", reviewersRouter(db));
  app.use("/proposals", proposalsRouter(db));
  app.use("/reviews", reviewsRouter(db));

  // The built UI. Any GET under /ui/ without a file extension gets index.html, so client routes work on a fresh load.
  app.use("/ui", express.static(webDir));
  app.use("/ui", (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path)) return next();
    res.sendFile(path.join(webDir, "index.html"), (err) => {
      if (err) next(err);
    });
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { type?: string; status?: number; message?: string; code?: string };
    if (e.type === "entity.parse.failed") {
      res.status(400).json({ error: "Request body is not valid JSON" });
      return;
    }
    if (typeof e.status === "number" && e.status >= 400 && e.status < 500) {
      res.status(e.status).json({ error: e.message ?? "Bad request" });
      return;
    }
    if (e.code === "23505") {
      res.status(409).json({ error: "A row with this name already exists" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
