import express, { type ErrorRequestHandler } from 'express';
import type { Db } from '../db/client.ts';
import { commentsRouter } from './comments.ts';
import { filesRouter } from './files.ts';
import { HttpError } from './http.ts';
import { locationsRouter } from './locations.ts';
import { uiRouter } from './ui.ts';
import { workOrdersRouter } from './work-orders.ts';

const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const status = (err as { status?: unknown })?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    const message = err instanceof Error && err.message ? err.message : 'bad request';
    res.status(status).json({ error: message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'internal error' });
};

export function createApp(db: Db) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/', (_req, res) => {
    res.redirect('/ui/');
  });

  app.use('/locations', locationsRouter(db));
  app.use('/work-orders', workOrdersRouter(db));
  app.use('/comments', commentsRouter(db));
  app.use('/files', filesRouter(db));
  app.use('/ui', uiRouter());

  app.use((req, res) => {
    res.status(404).json({ error: `no route for ${req.method} ${req.path}` });
  });
  app.use(errorHandler);
  return app;
}
