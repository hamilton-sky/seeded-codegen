// The two columns every generated table starts with. Copied as is into every generated app (src/db/columns.ts).
import { randomUUID } from "node:crypto";
import { text, timestamp } from "drizzle-orm/pg-core";

/** Text primary key filled with a random UUID (text, so an unknown id like "nope" is a 404, not a SQL error). */
export const id = () => text("id").primaryKey().$defaultFn(() => randomUUID());

/** When the row was created. */
export const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
