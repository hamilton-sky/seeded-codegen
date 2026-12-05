import express, { type NextFunction, type Request, type Response } from 'express';
import type { Db } from '../db/client.ts';
import { costCentresRouter } from './cost-centres.ts';
import { expensesCsvHandler, expensesRouter } from './expenses.ts';
import { filesRouter } from './files.ts';
import { HttpError } from './http.ts';
import { mountUi } from './ui.ts';

export function createApp(db: Db): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.get('/', (_req, res) => {
    res.redirect('/ui/');
  });

  app.use('/cost-centres', costCentresRouter(db));
  app.get('/expenses.csv', expensesCsvHandler(db));
  app.use('/expenses', expensesRouter(db));
  app.use('/files', filesRouter(db));

  mountUi(app);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const type = (err as { type?: string }).type;
    if (type === 'entity.parse.failed') {
      res.status(400).json({ error: 'The body is not valid JSON' });
      return;
    }
    if (type === 'entity.too.large') {
      res.status(400).json({ error: 'The upload is too large' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}
