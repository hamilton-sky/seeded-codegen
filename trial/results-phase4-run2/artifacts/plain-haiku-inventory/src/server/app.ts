import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "../db/client.ts";
import { itemsRouter } from "./items.ts";
import { HttpError } from "./errors.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(here, "../../dist/web");

export function createApp(db: Db): express.Express {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  // API: one router per resource.
  app.use("/items", itemsRouter(db));

  // UI: the built files, then index.html for client routes (paths without a file extension).
  app.use("/ui", express.static(webDir));
  app.use("/ui", (req, res, next) => {
    if (path.extname(req.path) !== "") {
      next();
      return;
    }
    res.sendFile(path.join(webDir, "index.html"), (err) => {
      if (err) res.status(503).json({ error: "the ui is not built: run npm run build" });
    });
  });

  // Unknown route.
  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  // Every error is JSON with an error message.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      const type = (err as { type?: unknown }).type;
      const message = type === "entity.parse.failed" ? "bad request: invalid JSON" : "bad request";
      res.status(status).json({ error: message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
