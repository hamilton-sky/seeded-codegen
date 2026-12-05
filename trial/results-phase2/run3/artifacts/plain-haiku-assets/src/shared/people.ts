import { z } from "zod";

export const DEPARTMENTS = ["engineering", "sales", "finance", "operations"] as const;

export const personInput = z.object({
  fullName: z.string().min(2).max(100),
  email: z.email().max(254),
  department: z.enum(DEPARTMENTS),
});

export const personPatch = personInput.partial();
