import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';

/** Serves the built UI (dist/web) and falls back to index.html for client-side routes. */
export function uiRouter(): Router {
  const dist = fileURLToPath(new URL('../../dist/web/', import.meta.url));
  const router = Router();
  router.use(express.static(dist, { index: 'index.html' }));
  router.get('/*splat', (req, res, next) => {
    if (extname(req.path) !== '') {
      next();
      return;
    }
    res.sendFile(join(dist, 'index.html'), (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'The UI is not built; run npm run build' });
    });
  });
  return router;
}
