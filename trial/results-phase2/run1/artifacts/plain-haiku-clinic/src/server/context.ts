import type { Db } from "../db/client.ts";

export interface AppContext {
  db: Db;
  /** Runs writes one at a time, so a check and the change it guards cannot interleave. */
  lock: <T>(work: () => Promise<T>) => Promise<T>;
}

export function createContext(db: Db): AppContext {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    db,
    lock: <T>(work: () => Promise<T>) => {
      const run = tail.then(work);
      tail = run.catch(() => undefined);
      return run;
    },
  };
}
