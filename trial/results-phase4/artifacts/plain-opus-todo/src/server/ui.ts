import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { Router } from "express";

const webDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

/** Serves the built UI from dist/web/, and index.html for client routes. */
export function uiRouter(): Router {
  const router = Router();
  router.use(express.static(webDir, { index: "index.html" }));
  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path) !== "") return next();
    const index = path.join(webDir, "index.html");
    if (!existsSync(index)) {
      res.status(404).json({ error: "UI not built; run npm run build" });
      return;
    }
    res.sendFile(index);
  });
  return router;
}
