import express, { type NextFunction, type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "../db/client.ts";
import { HttpError } from "./errors.ts";
import { itemsRouter } from "./items-router.ts";

const uiDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

export function createApp(db: Db) {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/items", itemsRouter(db));

  // The built UI. Paths without a file extension get index.html so client routes work on reload.
  app.use("/ui", express.static(uiDir));
  app.use("/ui", (req, res, next) => {
    const isPage = req.method === "GET" || req.method === "HEAD";
    if (!isPage || extname(req.path) !== "") {
      next();
      return;
    }
    const index = join(uiDir, "index.html");
    if (!existsSync(index)) {
      res.status(404).json({ error: "not found" });
      return;
    }
    res.sendFile(index, (err) => {
      if (err) next(err);
    });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { type?: unknown; status?: unknown; message?: unknown } | null;
    if (e && e.type === "entity.parse.failed") {
      res.status(400).json({ error: "bad request: body is not valid JSON" });
      return;
    }
    if (e && typeof e.status === "number" && e.status >= 400 && e.status < 500) {
      res.status(e.status).json({ error: typeof e.message === "string" ? e.message : "bad request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
