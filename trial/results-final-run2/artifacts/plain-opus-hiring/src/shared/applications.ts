import { z } from "zod";

export const stages = ["applied", "screening", "interview", "offer", "hired", "rejected", "withdrawn"] as const;
export const applicationActions = ["screen", "invite", "offer", "hire", "reject", "withdraw"] as const;
export type ApplicationAction = (typeof applicationActions)[number];

export const applicationCreateSchema = z.object({
  openingId: z.string({ error: "Opening is required" }).min(1, "Opening is required"),
  candidateId: z.string({ error: "Candidate is required" }).min(1, "Candidate is required"),
  coverNote: z.string({ error: "Cover note must be text" }).nullable().optional(),
});

/** Only the cover note can change; the opening and candidate are fixed once applied. */
export const applicationUpdateSchema = z.object({
  coverNote: z.string({ error: "Cover note must be text" }).nullable().optional(),
});

export type ApplicationInput = z.infer<typeof applicationCreateSchema>;

export type Application = {
  id: string;
  openingId: string;
  candidateId: string;
  coverNote: string | null;
  stage: (typeof stages)[number];
  interviewCount: number;
  passCount: number;
  averageScore: number | null;
};

export type Page<T> = { items: T[]; total: number };
