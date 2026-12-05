import express from "express";
import type { Express, NextFunction, Request, Response } from "express";
import { join } from "node:path";

// Serves the built UI under /ui/. Any extension-less path under /ui/ gets index.html so the
// client router can handle it.
export function mountUi(app: Express, webDir: string): void {
  app.use("/ui", express.static(webDir));
  app.use("/ui", (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    if (/\.[A-Za-z0-9]+$/.test(req.path)) {
      next();
      return;
    }
    res.sendFile(join(webDir, "index.html"), (err) => {
      if (err) next(err);
    });
  });
}
