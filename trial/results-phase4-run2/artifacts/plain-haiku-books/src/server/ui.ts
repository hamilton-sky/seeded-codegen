import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const distWeb = fileURLToPath(new URL("../../dist/web/", import.meta.url));

// Serves the built UI under /ui/. Paths without a file extension get index.html so client routes work.
export function uiRouter(): Router {
  const router = express.Router();
  router.use(express.static(distWeb));
  router.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (extname(req.path) !== "") return next();
    res.sendFile(join(distWeb, "index.html"), (err) => {
      if (err) next(err);
    });
  });
  return router;
}
