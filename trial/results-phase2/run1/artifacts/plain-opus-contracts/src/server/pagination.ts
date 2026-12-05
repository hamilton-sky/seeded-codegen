import { z } from "zod";

export const pageQuerySchema = z.object({
  limit: z
    .string()
    .regex(/^\d+$/, "Limit must be a whole number")
    .transform(Number)
    .refine((n) => n >= 1 && n <= 1000, "Limit must be between 1 and 1000")
    .optional(),
  offset: z.string().regex(/^\d+$/, "Offset must be a whole number").transform(Number).optional(),
});

export const DEFAULT_LIMIT = 10;
