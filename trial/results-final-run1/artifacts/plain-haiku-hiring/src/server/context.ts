import type { Db } from "../db/client.ts";
import type { Notifier } from "./hr.ts";

export interface AppContext {
  db: Db;
  notify: Notifier;
}
