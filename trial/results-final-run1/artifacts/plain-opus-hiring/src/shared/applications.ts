import { z } from "zod";
import { optionalText, requiredText } from "./common.ts";

export const stages = [
  "applied",
  "screening",
  "interview",
  "offer",
  "hired",
  "rejected",
  "withdrawn",
] as const;
export const applicationMoves = ["screen", "invite", "offer", "hire", "reject", "withdraw"] as const;

export type Stage = (typeof stages)[number];
export type ApplicationMove = (typeof applicationMoves)[number];

/** Stages an application never leaves. */
export const finalStages: readonly Stage[] = ["hired", "rejected", "withdrawn"];

export const applicationCreateSchema = z.object({
  openingId: requiredText("openingId"),
  candidateId: requiredText("candidateId"),
  coverNote: optionalText("coverNote"),
});

/** The opening and candidate are fixed once applied; only the cover note changes. */
export const applicationUpdateSchema = z.object({
  coverNote: optionalText("coverNote"),
});

export const applicationListQuerySchema = z.object({
  stage: z.string().optional(),
  openingId: z.string().optional(),
  candidateId: z.string().optional(),
  limit: z.coerce
    .number({ error: "limit must be a whole number" })
    .int({ error: "limit must be a whole number" })
    .min(0, { error: "limit must not be negative" })
    .default(20),
  offset: z.coerce
    .number({ error: "offset must be a whole number" })
    .int({ error: "offset must be a whole number" })
    .min(0, { error: "offset must not be negative" })
    .default(0),
});

export type Application = {
  id: string;
  openingId: string;
  candidateId: string;
  coverNote: string | null;
  stage: Stage;
  interviewCount: number;
  passCount: number;
  averageScore: number | null;
};

export type Page<T> = { items: T[]; total: number };
