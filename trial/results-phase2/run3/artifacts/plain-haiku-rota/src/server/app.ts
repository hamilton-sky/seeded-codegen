import express, { type NextFunction, type Request, type Response } from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "../db/client.ts";
import { ApiError } from "./http.ts";
import { shiftsRouter } from "./shifts.ts";
import { signupsRouter } from "./signups.ts";
import { volunteersRouter } from "./volunteers.ts";

const webDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

export function createApp(db: Db) {
  const app = express();
  app.use(express.json({ limit: "100kb" }));

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/volunteers", volunteersRouter(db));
  app.use("/shifts", shiftsRouter(db));
  app.use("/signups", signupsRouter(db));

  // The built UI: real files first, then index.html for client routes (no extension).
  app.use("/ui", express.static(webDir));
  app.use("/ui", (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path)) return next();
    const index = path.join(webDir, "index.html");
    if (!existsSync(index)) return next();
    res.sendFile(index);
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { type?: unknown };
    if (typeof e.type === "string" && e.type.startsWith("entity.")) {
      res.status(400).json({ error: "request body is not valid JSON" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
