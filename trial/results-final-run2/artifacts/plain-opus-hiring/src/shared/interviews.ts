import { z } from "zod";

export const interviewCreateSchema = z.object({
  applicationId: z.string({ error: "Application is required" }).min(1, "Application is required"),
  score: z
    .number({ error: "Score must be a whole number from 1 to 5" })
    .int("Score must be a whole number from 1 to 5")
    .min(1, "Score must be a whole number from 1 to 5")
    .max(5, "Score must be a whole number from 1 to 5"),
  passed: z.boolean({ error: "Passed must be true or false" }),
  notes: z.string({ error: "Notes must be text" }).nullable().optional(),
});

/** The application a write-up belongs to is fixed once written. */
export const interviewUpdateSchema = interviewCreateSchema.omit({ applicationId: true }).partial();

export type InterviewInput = z.infer<typeof interviewCreateSchema>;

export type Interview = {
  id: string;
  applicationId: string;
  score: number;
  passed: boolean;
  notes: string | null;
  interviewerId: string;
};
