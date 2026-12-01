import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import type { Express, NextFunction, Request, Response } from "express";

const distWeb = fileURLToPath(new URL("../../dist/web", import.meta.url));

// Serves the built UI under /ui/. Any path without a file extension gets index.html,
// so client routes work on a fresh load.
export function serveUi(app: Express): void {
  app.use("/ui", express.static(distWeb));
  app.use("/ui", (req: Request, res: Response, next: NextFunction) => {
    const isPage = (req.method === "GET" || req.method === "HEAD") && path.extname(req.path) === "";
    if (!isPage) return next();
    res.sendFile(path.join(distWeb, "index.html"), (err) => {
      if (err) next();
    });
  });
}
