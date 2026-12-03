import type { Db } from '../db/client.ts';
import type { Payments } from './payments.ts';

export type AppDeps = {
  db: Db;
  payments: Payments;
};
