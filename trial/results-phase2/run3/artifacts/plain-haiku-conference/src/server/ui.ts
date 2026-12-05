import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webDir = fileURLToPath(new URL("../../dist/web", import.meta.url));
const indexFile = path.join(webDir, "index.html");

/** Serves the built UI under /ui/, with index.html for client routes that have no file extension. */
export function mountUi(app: Express) {
  app.use("/ui", express.static(webDir));
  app.use("/ui", (req: Request, res: Response, next: NextFunction) => {
    if (path.extname(req.path) || !existsSync(indexFile)) {
      next();
      return;
    }
    res.sendFile(indexFile);
  });
}
