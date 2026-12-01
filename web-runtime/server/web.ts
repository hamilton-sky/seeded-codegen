// The UI on the app's port: web() is mounted at /ui and serves the vite build (dist/web). Copied as is into every
// --ui app (src/server/web.ts). Any caller reaches it, so it never builds a filesystem path from the URL itself:
// files come only through express.static, whose `send` answers 403 for any decoded path with a `..` segment and,
// with the default `fallthrough`, passes that 4xx on to the next handler; the fallback only ever sends index.html.
import express, { type Router } from "express";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";

/** dist/web of the app: this file is src/server/web.ts. */
const WEB_DIR = fileURLToPath(new URL("../../dist/web/", import.meta.url));

/**
 * Serves the built files; a GET (or HEAD) that names no file and has no extension is a client route and gets
 * index.html. Anything else that is not found, and everything when the UI is not built, goes on to the app's
 * JSON 404.
 */
export function web(): Router {
  const router = express.Router();
  router.use(express.static(WEB_DIR));
  router.use((req, res, next) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || extname(req.path) !== "") {
      next();
      return;
    }
    res.sendFile("index.html", { root: WEB_DIR }, (err) => {
      if (err) next(res.headersSent ? err : undefined);
    });
  });
  return router;
}
