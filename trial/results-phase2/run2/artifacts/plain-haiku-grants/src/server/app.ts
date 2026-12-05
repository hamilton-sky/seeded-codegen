import express, { type NextFunction, type Request, type Response } from 'express';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from '../db/client.ts';
import { HttpError } from './common.ts';
import { organisationsRouter } from './organisations.ts';
import { proposalsRouter } from './proposals.ts';
import { reviewersRouter } from './reviewers.ts';
import { reviewsRouter } from './reviews.ts';

export function createApp(db: Db) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/', (_req, res) => {
    res.redirect('/ui/');
  });

  app.use('/organisations', organisationsRouter(db));
  app.use('/reviewers', reviewersRouter(db));
  app.use('/proposals', proposalsRouter(db));
  app.use('/reviews', reviewsRouter(db));

  // The built UI. Client routes (paths without a file extension) get index.html.
  const webDir = fileURLToPath(new URL('../../dist/web/', import.meta.url));
  app.use('/ui', express.static(webDir));
  app.use('/ui', (req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || extname(req.path) !== '') {
      next();
      return;
    }
    res.sendFile(join(webDir, 'index.html'), (err) => {
      if (err) next();
    });
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const e = err as { type?: string; status?: number; message?: string };
    if (e.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Request body must be valid JSON' });
      return;
    }
    if (typeof e.status === 'number' && e.status >= 400 && e.status < 500) {
      res.status(e.status).json({ error: e.message ?? 'Bad request' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}
