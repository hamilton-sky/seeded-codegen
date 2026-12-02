import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { Router } from "express";

const webDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

/** Serves the built UI from dist/web/, with index.html for every client route. */
export function uiRouter() {
  const router = Router();
  router.use(express.static(webDir, { index: "index.html" }));
  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (path.extname(req.path)) return next();
    const indexFile = path.join(webDir, "index.html");
    if (!existsSync(indexFile)) {
      res.status(404).json({ error: "The UI has not been built. Run npm run build." });
      return;
    }
    res.sendFile(indexFile);
  });
  return router;
}
