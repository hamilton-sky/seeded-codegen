import express, { type NextFunction, type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "../db/client.ts";
import { authorsRouter } from "./authors.ts";
import { HttpError } from "./http.ts";
import { postsRouter } from "./posts.ts";

// The UI build, as `npm run build` writes it.
const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));

export function createApp(db: Db) {
  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.redirect("/ui/");
  });

  app.use("/authors", authorsRouter(db));
  app.use("/posts", postsRouter(db));

  app.use("/ui", express.static(webDir));
  // Client routes such as /ui/posts/new: any GET under /ui without a file extension gets index.html.
  app.use("/ui", (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (extname(req.path) !== "") return next();
    const index = join(webDir, "index.html");
    if (!existsSync(index)) return next();
    res.sendFile(index);
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  app.use(errorHandler);
  return app;
}

function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (typeof err === "object" && err !== null && "type" in err && err.type === "entity.parse.failed") {
    res.status(400).json({ error: "bad request: body is not valid JSON" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "internal error" });
}
