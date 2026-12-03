import { z } from "zod";
import { optionalText } from "./text.ts";

// applicationId is fixed once a write-up exists; interviewerId is taken from the caller.
export const interviewCreate = z.object({
  applicationId: z.string().min(1, "Application is required"),
  score: z.number().int().min(1, "Score must be from 1 to 5").max(5, "Score must be from 1 to 5"),
  passed: z.boolean(),
  notes: optionalText(),
});

export const interviewUpdate = z
  .object({
    score: z.number().int().min(1, "Score must be from 1 to 5").max(5, "Score must be from 1 to 5"),
    passed: z.boolean(),
    notes: optionalText(),
  })
  .partial();
