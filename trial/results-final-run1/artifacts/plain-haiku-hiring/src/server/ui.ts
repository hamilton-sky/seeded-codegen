import express, { Router } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Serves the built UI from dist/web under /ui/. Paths without a file extension get index.html,
// so client routes such as /ui/openings/new work on a fresh page load.
export function uiRouter(): Router {
  const root = fileURLToPath(new URL("../../dist/web", import.meta.url));
  const router = Router();
  router.use(express.static(root));
  router.use((req, res, next) => {
    if (path.extname(req.path)) {
      next();
      return;
    }
    res.sendFile(path.join(root, "index.html"), (error) => {
      if (error) next(error);
    });
  });
  return router;
}
