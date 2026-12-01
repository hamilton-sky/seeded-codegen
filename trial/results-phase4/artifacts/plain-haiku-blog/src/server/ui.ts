import express from "express";
import type { NextFunction, Request, Response, Router } from "express";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sendError } from "./http.ts";

const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

// Serves the built UI under /ui/. Any extensionless path under /ui/ gets index.html,
// so client routes such as /ui/authors/new load directly.
export function uiRouter(): Router {
  const router = express.Router();
  router.use(express.static(webDir, { index: "index.html" }));
  router.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (extname(req.path) !== "") return next();
    const index = join(webDir, "index.html");
    if (!existsSync(index)) return sendError(res, 404, "not found: the UI has not been built");
    res.sendFile(index);
  });
  return router;
}
