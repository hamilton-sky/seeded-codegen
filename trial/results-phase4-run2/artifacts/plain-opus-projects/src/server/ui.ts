import express, { Router } from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const distDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

/** Serves the built UI from dist/web/, with index.html for every client route. */
export function uiRouter(): Router {
  const router = Router();
  router.use(express.static(distDir, { index: "index.html" }));
  router.get("/{*splat}", (req, res, next) => {
    if (path.extname(req.path) !== "") {
      next();
      return;
    }
    const index = path.join(distDir, "index.html");
    if (!existsSync(index)) {
      res.status(404).json({ error: "The UI is not built: run npm run build" });
      return;
    }
    res.sendFile(index);
  });
  return router;
}
