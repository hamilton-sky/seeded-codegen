import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import express, { Router, type NextFunction, type Request, type Response } from "express";

const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

// Serves the built UI under /ui/. Any GET without a file extension gets index.html,
// so the client routes work on a fresh page load.
export function uiRouter(): Router {
  const router = Router();
  router.use(express.static(webDir));
  router.use((req: Request, res: Response, next: NextFunction) => {
    const isRead = req.method === "GET" || req.method === "HEAD";
    if (!isRead || extname(req.path) !== "") {
      next();
      return;
    }
    res.sendFile(join(webDir, "index.html"));
  });
  return router;
}
