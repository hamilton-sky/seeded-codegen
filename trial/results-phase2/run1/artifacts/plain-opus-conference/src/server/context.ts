import type { Db } from "../db/client.ts";
import type { Mutex } from "./http.ts";

export interface Ctx {
  db: Db;
  lock: Mutex;
}
