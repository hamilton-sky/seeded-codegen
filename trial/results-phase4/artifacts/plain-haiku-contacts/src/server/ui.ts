import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response, type Router } from "express";

// The built UI (dist/web), served under /ui/. Any GET for a path without a file
// extension gets index.html, so client routes work on a fresh page load.
const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

export function uiRouter(): Router {
  const router = express.Router();
  router.use(express.static(webDir, { index: "index.html" }));
  router.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    if (path.extname(req.path) !== "") {
      next();
      return;
    }
    res.sendFile(path.join(webDir, "index.html"), (err) => {
      if (err) next(err);
    });
  });
  return router;
}
