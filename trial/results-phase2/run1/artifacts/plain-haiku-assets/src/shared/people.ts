import { z } from "zod";
import { DEPARTMENTS } from "./rules.ts";

export const personCreate = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "fullName must be 2 to 100 characters")
    .max(100, "fullName must be 2 to 100 characters"),
  email: z.string().trim().pipe(z.email("email must be a valid address")),
  department: z.enum(DEPARTMENTS, "department must be engineering, sales, finance or operations"),
});

export const personUpdate = personCreate.partial();

export const personFilter = z.object({
  department: z.enum(DEPARTMENTS).optional(),
});
