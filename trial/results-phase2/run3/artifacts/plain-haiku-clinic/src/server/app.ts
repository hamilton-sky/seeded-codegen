import express, { type NextFunction, type Request, type Response } from 'express';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from '../db/client.ts';
import { appointmentsRouter } from './appointments.ts';
import { HttpError } from './common.ts';
import { patientsRouter } from './patients.ts';
import { practitionersRouter } from './practitioners.ts';

export function createApp(db: Db) {
  const app = express();
  app.use(express.json());

  app.get('/', (_req, res) => {
    res.redirect('/ui/');
  });

  app.use('/practitioners', practitionersRouter(db));
  app.use('/patients', patientsRouter(db));
  app.use('/appointments', appointmentsRouter(db));

  // The built UI. Client routes without a file extension get index.html.
  const webDir = fileURLToPath(new URL('../../dist/web/', import.meta.url));
  app.use('/ui', express.static(webDir));
  app.use('/ui', (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' || extname(req.path) !== '') {
      next();
      return;
    }
    res.sendFile(join(webDir, 'index.html'), (err) => {
      if (err) next(err);
    });
  });

  app.use((req: Request, res: Response) => {
    res.status(404).json({ error: `no route for ${req.method} ${req.path}` });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const status = err instanceof Object && 'status' in err ? (err as { status: unknown }).status : undefined;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      res.status(status).json({ error: 'the request could not be read' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'internal error' });
  });

  return app;
}
