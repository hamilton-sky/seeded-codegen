import { z } from "zod";
import { optionalText, requiredText } from "./common.ts";

const score = z
  .number({ error: "score must be a whole number from 1 to 5" })
  .int({ error: "score must be a whole number from 1 to 5" })
  .min(1, { error: "score must be a whole number from 1 to 5" })
  .max(5, { error: "score must be a whole number from 1 to 5" });

export const interviewCreateSchema = z.object({
  applicationId: requiredText("applicationId"),
  score,
  passed: z.boolean({ error: "passed must be true or false" }),
  notes: optionalText("notes"),
});

/** The application a write-up belongs to is fixed. */
export const interviewUpdateSchema = z.object({
  score: score.optional(),
  passed: z.boolean({ error: "passed must be true or false" }).optional(),
  notes: optionalText("notes"),
});

export type Interview = {
  id: string;
  applicationId: string;
  score: number;
  passed: boolean;
  notes: string | null;
  interviewerId: string;
};
