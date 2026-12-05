import { z } from "zod";
import { LAPTOP_STATUSES, isoDate } from "./rules.ts";

export const laptopCreate = z.object({
  serial: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{4,30}$/, "serial must be 4 to 30 letters and digits"),
  model: z.string().trim().min(2, "model must be 2 to 80 characters").max(80, "model must be 2 to 80 characters"),
  purchasedOn: isoDate,
  warrantyEnds: isoDate,
  assignedToId: z.string().min(1).nullable().optional(),
});

export const laptopUpdate = laptopCreate.partial();

export const laptopQuery = z.object({
  q: z.string().trim().optional(),
  status: z.enum(LAPTOP_STATUSES).optional(),
  assignedToId: z.string().min(1).optional(),
  "warrantyEnds.gte": isoDate.optional(),
  "warrantyEnds.lt": isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
