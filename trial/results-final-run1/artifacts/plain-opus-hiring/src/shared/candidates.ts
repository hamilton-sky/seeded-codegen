import { z } from "zod";
import { optionalText, requiredText } from "./common.ts";

export const sources = ["referral", "job-board", "agency", "careers-site"] as const;
export type Source = (typeof sources)[number];

export const candidateCreateSchema = z.object({
  fullName: requiredText("fullName"),
  email: z
    .string({ error: "email is required" })
    .trim()
    .pipe(z.email({ error: "email must be an email address" })),
  source: z.enum(sources, { error: `source must be one of ${sources.join(", ")}` }),
  phone: optionalText("phone"),
});

export const candidateUpdateSchema = candidateCreateSchema.partial();

export type Candidate = {
  id: string;
  fullName: string;
  email: string;
  source: Source;
  phone: string | null;
  applicationCount: number;
};
