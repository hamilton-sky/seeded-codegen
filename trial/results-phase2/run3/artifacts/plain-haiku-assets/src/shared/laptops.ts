import { z } from "zod";
import { isoDate } from "./dates.ts";

export const laptopInput = z.object({
  serial: z.string().regex(/^[A-Za-z0-9]{4,30}$/, "must be 4 to 30 letters and digits"),
  model: z.string().min(2).max(80),
  purchasedOn: isoDate,
  warrantyEnds: isoDate,
  assignedToId: z.string().min(1).nullable().optional(),
});

export const laptopPatch = laptopInput.partial();
