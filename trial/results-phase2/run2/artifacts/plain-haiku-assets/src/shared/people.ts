import { z } from "zod";

export const DEPARTMENTS = ["engineering", "sales", "finance", "operations"] as const;
export type Department = (typeof DEPARTMENTS)[number];

export const departmentSchema = z.enum(DEPARTMENTS);

export const personInput = z.object({
  fullName: z
    .string()
    .min(2, "must be at least 2 characters")
    .max(100, "must be at most 100 characters"),
  email: z.email("must be a valid email address"),
  department: departmentSchema,
});

export const personPatch = personInput.partial();
