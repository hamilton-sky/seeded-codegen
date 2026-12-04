// The counters of the record numbers (src/server/numbers.ts): one row per counter, `<path>.<column>` (and `:<year>` for a
// counter that starts again each year). Copied as is into a generated app (src/db/number-sequences-schema.ts) only when a
// resource declares `number`.
import { integer, pgTable, text } from "drizzle-orm/pg-core";

export const codegenNumberSequences = pgTable("codegen_number_sequences", {
  key: text("key").primaryKey(),
  value: integer("value").notNull(),
});
