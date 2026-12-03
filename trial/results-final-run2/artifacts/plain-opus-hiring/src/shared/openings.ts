import { z } from "zod";

export const departments = ["engineering", "sales", "design", "support"] as const;
export const openingStatuses = ["open", "on-hold", "filled", "closed"] as const;
export const openingActions = ["hold", "resume", "fill", "close", "reopen"] as const;
export type OpeningAction = (typeof openingActions)[number];

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export const closesOnSchema = z
  .string({ error: "Closes on must be a date (YYYY-MM-DD)" })
  .refine(isRealDate, { message: "Closes on must be a date (YYYY-MM-DD)" });

export const openingCreateSchema = z.object({
  title: z.string({ error: "Title is required" }).trim().min(1, "Title is required"),
  department: z.enum(departments, { error: "Department must be one of engineering, sales, design, support" }),
  location: z.string({ error: "Location is required" }).trim().min(1, "Location is required"),
  headcount: z
    .number({ error: "Headcount must be a whole number" })
    .int("Headcount must be a whole number")
    .min(1, "Headcount must be at least 1"),
  closesOn: closesOnSchema.nullable().optional(),
});

export const openingUpdateSchema = openingCreateSchema.partial();

export type OpeningInput = z.infer<typeof openingCreateSchema>;

export type Opening = {
  id: string;
  title: string;
  department: (typeof departments)[number];
  location: string;
  headcount: number;
  closesOn: string | null;
  status: (typeof openingStatuses)[number];
  applicationCount: number;
  hiredCount: number;
};
