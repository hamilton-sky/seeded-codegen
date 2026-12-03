import { z } from "zod";
import { sources } from "./enums.ts";
import { optionalText } from "./text.ts";

export const candidateCreate = z.object({
  fullName: z.string().trim().min(1, "Full name is required"),
  email: z.string().trim().pipe(z.email("Email must be a valid address")),
  source: z.enum(sources),
  phone: optionalText(),
});

export const candidateUpdate = candidateCreate.partial();
