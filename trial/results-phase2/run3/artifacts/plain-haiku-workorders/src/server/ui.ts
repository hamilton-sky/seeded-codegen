import express, { Router } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const WEB_DIST = fileURLToPath(new URL('../../dist/web', import.meta.url));

// Serves the built UI under /ui/. Any GET without a file extension gets index.html so client routes work on a fresh load.
export function uiRouter(): Router {
  const router = Router();
  router.use(express.static(WEB_DIST));
  router.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (path.extname(req.path)) return next();
    res.sendFile(path.join(WEB_DIST, 'index.html'), (err) => {
      if (err) next(err);
    });
  });
  return router;
}
