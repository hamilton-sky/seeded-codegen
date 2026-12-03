import { z } from "zod";
import { isValidDate, requiredText } from "./common.ts";

export const departments = ["engineering", "sales", "design", "support"] as const;
export const openingStatuses = ["open", "on-hold", "filled", "closed"] as const;
export const openingMoves = ["hold", "resume", "fill", "close", "reopen"] as const;

export type Department = (typeof departments)[number];
export type OpeningStatus = (typeof openingStatuses)[number];
export type OpeningMove = (typeof openingMoves)[number];

const closesOn = z
  .string({ error: "closesOn must be a date as YYYY-MM-DD" })
  .refine(isValidDate, { error: "closesOn must be a date as YYYY-MM-DD" })
  .nullish()
  .transform((v) => (v === undefined ? undefined : v ?? null));

export const openingCreateSchema = z.object({
  title: requiredText("title"),
  department: z.enum(departments, {
    error: `department must be one of ${departments.join(", ")}`,
  }),
  location: requiredText("location"),
  headcount: z
    .number({ error: "headcount must be a whole number" })
    .int({ error: "headcount must be a whole number" })
    .min(1, { error: "headcount must be at least 1" }),
  closesOn,
});

export const openingUpdateSchema = openingCreateSchema.partial();

export type OpeningInput = z.input<typeof openingCreateSchema>;

export type Opening = {
  id: string;
  title: string;
  department: Department;
  location: string;
  headcount: number;
  closesOn: string | null;
  status: OpeningStatus;
  applicationCount: number;
  hiredCount: number;
};
