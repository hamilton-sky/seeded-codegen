import express, { type NextFunction, type Request, type Response } from "express";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../../dist/web/", import.meta.url));

// Serves the built UI under /ui/: the files, then index.html for every client route.
export function uiRouter(): express.Router {
  const router = express.Router();
  router.use(express.static(dist, { index: "index.html" }));
  router.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (extname(req.path) !== "") return next();
    res.sendFile(join(dist, "index.html"), (err) => {
      if (err) res.status(503).json({ error: "the UI is not built; run npm run build" });
    });
  });
  return router;
}
