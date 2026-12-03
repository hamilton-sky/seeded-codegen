import express from 'express';
import type { AppDeps } from './deps.ts';
import { errorHandler } from './errors.ts';
import { assessmentsRouter } from './assessments.router.ts';
import { claimItemsRouter } from './claim-items.router.ts';
import { claimsRouter } from './claims.router.ts';
import { policiesRouter } from './policies.router.ts';
import { uiRouter } from './ui.ts';

export function createApp(deps: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/', (_req, res) => {
    res.redirect('/ui/');
  });
  app.use('/policies', policiesRouter(deps));
  app.use('/claims', claimsRouter(deps));
  app.use('/claim-items', claimItemsRouter(deps));
  app.use('/assessments', assessmentsRouter(deps));
  app.use('/ui', uiRouter());

  app.use((req, res) => {
    res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
  });
  app.use(errorHandler);
  return app;
}
