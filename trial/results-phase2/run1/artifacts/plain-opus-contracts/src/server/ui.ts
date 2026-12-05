import express, { Router } from "express";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const distDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

/** Serves the built UI under /ui/, with index.html for every client route. */
export function uiRouter(): Router {
  const router = Router();
  router.use(express.static(distDir, { index: "index.html" }));
  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (extname(req.path) !== "") return next();
    const index = join(distDir, "index.html");
    if (!existsSync(index)) {
      res.status(404).json({ error: "The UI has not been built: run npm run build" });
      return;
    }
    res.sendFile(index);
  });
  return router;
}
