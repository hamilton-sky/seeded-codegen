import express, { Router } from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const distDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

/** Serves the built UI (dist/web) and index.html for every client route without a file extension. */
export function staticUi(): Router {
  const router = Router();
  router.use(express.static(distDir, { index: "index.html" }));
  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path) !== "") return next();
    const index = path.join(distDir, "index.html");
    if (!existsSync(index)) {
      res.status(404).json({ error: "The UI has not been built. Run npm run build." });
      return;
    }
    res.sendFile(index);
  });
  return router;
}
