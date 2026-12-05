import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { Router } from "express";

const webDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

/** Serves the built UI (dist/web) under /ui, and index.html for every client route. */
export function uiRouter(): Router {
  const router = Router();
  router.use(express.static(webDir));
  router.use((req, res, next) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || path.extname(req.path)) return next();
    const index = path.join(webDir, "index.html");
    if (!existsSync(index)) {
      res.status(404).json({ error: "The UI is not built; run npm run build" });
      return;
    }
    res.sendFile(index);
  });
  return router;
}
