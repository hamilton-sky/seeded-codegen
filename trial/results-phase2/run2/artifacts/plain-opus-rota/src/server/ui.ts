import express, { Router } from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Serves the built UI from dist/web/ under /ui/, with index.html for client routes. */
export function uiRouter(): Router {
  const dir = fileURLToPath(new URL("../../dist/web", import.meta.url));
  const index = path.join(dir, "index.html");
  const router = Router();
  router.use(express.static(dir, { index: "index.html" }));
  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path)) return next();
    if (!existsSync(index)) {
      res.status(503).json({ error: "The UI has not been built: run npm run build" });
      return;
    }
    res.sendFile(index);
  });
  return router;
}
