import express, { type NextFunction, type Request, type Response } from 'express';
import type { Db } from '../db/client.ts';
import { costCentreRouter } from './cost-centres.router.ts';
import { expenseCsvHandler, expenseRouter } from './expenses.router.ts';
import { fileRouter } from './files.router.ts';
import { HttpError } from './http.ts';
import { mountUi } from './ui.ts';

export function createApp(db: Db): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/', (_req, res) => {
    res.redirect('/ui/');
  });

  app.use('/cost-centres', costCentreRouter(db));
  app.get('/expenses.csv', expenseCsvHandler(db));
  app.use('/expenses', expenseRouter(db));
  app.use('/files', fileRouter(db));

  mountUi(app);

  app.use((_req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const known = err as { type?: string } | null;
    if (known?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'the request body is not valid JSON' });
      return;
    }
    if (known?.type === 'entity.too.large') {
      res.status(413).json({ error: 'the upload is too large' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'internal error' });
  });

  return app;
}
