import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { shifts } from "./shifts.ts";
import { volunteers } from "./volunteers.ts";

export const signups = pgTable("signups", {
  id: text("id").primaryKey(),
  shiftId: text("shift_id")
    .notNull()
    .references(() => shifts.id, { onDelete: "cascade" }),
  volunteerId: text("volunteer_id")
    .notNull()
    .references(() => volunteers.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("confirmed"),
  signedUpBy: text("signed_up_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export type SignupRow = typeof signups.$inferSelect;
