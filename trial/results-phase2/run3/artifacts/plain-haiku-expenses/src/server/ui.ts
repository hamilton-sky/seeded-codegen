import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Serves the built UI (dist/web) under /ui/, with index.html for client routes. */
export function mountUi(app: express.Express): void {
  const dist = fileURLToPath(new URL('../../dist/web/', import.meta.url));

  app.use('/ui', express.static(dist));

  app.get(/^\/ui(\/.*)?$/, (req, res, next) => {
    if (path.extname(req.path)) {
      next();
      return;
    }
    res.sendFile(path.join(dist, 'index.html'), (err) => {
      if (err) next(err);
    });
  });
}
