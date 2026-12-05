import { z } from "zod";
import { isoDate } from "./common.ts";

export const LAPTOP_STATUSES = ["in-stock", "assigned", "repair", "retired"] as const;
export type LaptopStatus = (typeof LAPTOP_STATUSES)[number];

export const laptopStatusSchema = z.enum(LAPTOP_STATUSES);

export const laptopInput = z.object({
  serial: z.string().regex(/^[A-Za-z0-9]{4,30}$/, "must be 4 to 30 letters and digits"),
  model: z
    .string()
    .min(2, "must be at least 2 characters")
    .max(80, "must be at most 80 characters"),
  purchasedOn: isoDate,
  warrantyEnds: isoDate,
  assignedToId: z.string().min(1, "must be a person id").nullable().optional(),
});

export const laptopPatch = laptopInput.partial();
