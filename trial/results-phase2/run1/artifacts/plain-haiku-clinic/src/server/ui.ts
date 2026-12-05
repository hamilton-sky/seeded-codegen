import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import express, { Router } from "express";

const DIST = fileURLToPath(new URL("../../dist/web/", import.meta.url));

/** Serves the built UI under /ui: files as they are, index.html for any extensionless client route. */
export function uiRouter(): Router {
  const router = Router();
  router.use(express.static(DIST));
  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (extname(req.path) !== "") return next();
    const index = join(DIST, "index.html");
    if (!existsSync(index)) {
      res.status(503).json({ error: "The UI is not built; run npm run build" });
      return;
    }
    res.sendFile(index);
  });
  return router;
}
