import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { Router } from "express";

const distDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

/** Serves the built UI from dist/web/, with index.html for every client route. */
export function uiRouter(): Router {
  const router = Router();
  router.use(express.static(distDir, { index: "index.html" }));
  router.get("/{*splat}", (req, res, next) => {
    if (path.extname(req.path)) return next();
    const indexFile = path.join(distDir, "index.html");
    if (!existsSync(indexFile)) {
      res.status(404).json({ error: "UI not built: run npm run build" });
      return;
    }
    res.sendFile(indexFile);
  });
  return router;
}
