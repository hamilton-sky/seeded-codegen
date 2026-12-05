import { z } from "zod";

export const proposalStatuses = [
  "draft",
  "submitted",
  "in-review",
  "funded",
  "declined",
  "withdrawn",
] as const;

const wholeCents = (value: number) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

export const proposalInput = z.object({
  organisationId: z.string().min(1, "Organisation is required"),
  title: z
    .string()
    .min(5, "Title must be at least 5 characters")
    .max(150, "Title must be at most 150 characters"),
  summary: z
    .string()
    .min(200, "Summary must be at least 200 characters")
    .max(20000, "Summary must be at most 20000 characters"),
  amountRequested: z
    .number({ error: "Amount must be a number" })
    .min(1000, "Amount must be at least 1000")
    .max(250000, "Amount must be at most 250000")
    .refine(wholeCents, "Amount must be in whole cents"),
});

const numberParam = z.string().regex(/^-?\d+(\.\d+)?$/, "Must be a number").transform(Number);
const wholeParam = z.string().regex(/^\d+$/, "Must be a whole number").transform(Number);

export const proposalQuery = z.object({
  q: z.string().optional(),
  status: z.enum(proposalStatuses).optional(),
  organisationId: z.string().optional(),
  "amountRequested.gte": numberParam.optional(),
  "amountRequested.lte": numberParam.optional(),
  "averageScore.gte": numberParam.optional(),
  limit: wholeParam.pipe(z.number().min(1).max(1000)).optional(),
  offset: wholeParam.optional(),
});
