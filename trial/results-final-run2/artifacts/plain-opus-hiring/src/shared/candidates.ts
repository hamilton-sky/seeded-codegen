import { z } from "zod";

export const sources = ["referral", "job-board", "agency", "careers-site"] as const;

export const candidateCreateSchema = z.object({
  fullName: z.string({ error: "Full name is required" }).trim().min(1, "Full name is required"),
  email: z.email({ error: "Email must be a valid email address" }),
  source: z.enum(sources, { error: "Source must be one of referral, job-board, agency, careers-site" }),
  phone: z.string({ error: "Phone must be text" }).nullable().optional(),
});

export const candidateUpdateSchema = candidateCreateSchema.partial();

export type CandidateInput = z.infer<typeof candidateCreateSchema>;

export type Candidate = {
  id: string;
  fullName: string;
  email: string;
  source: (typeof sources)[number];
  phone: string | null;
  applicationCount: number;
};
