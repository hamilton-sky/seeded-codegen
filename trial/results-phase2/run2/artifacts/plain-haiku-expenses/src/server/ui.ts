import { existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

// The UI is the build in dist/web, served under /ui/. Client routes get index.html.
const webDir = fileURLToPath(new URL('../../dist/web/', import.meta.url));

export function mountUi(app: express.Express): void {
  app.use('/ui', express.static(webDir, { index: false }));
  app.use('/ui', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (extname(req.path) !== '') return next();
    const index = join(webDir, 'index.html');
    if (!existsSync(index)) return next();
    res.sendFile(index);
  });
}
