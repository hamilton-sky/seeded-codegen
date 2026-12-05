import { z } from "zod";

export const departments = ["engineering", "sales", "finance", "operations"] as const;
export type Department = (typeof departments)[number];

const fullName = z
  .string({ error: "is required" })
  .trim()
  .min(2, "must be 2 to 100 characters")
  .max(100, "must be 2 to 100 characters");
const email = z.email({ error: "must be an email address" }).max(254, "is too long");
const department = z.enum(departments, { error: `must be one of ${departments.join(", ")}` });

export const personCreateSchema = z.object({ fullName, email, department });
export const personUpdateSchema = z.object({
  fullName: fullName.optional(),
  email: email.optional(),
  department: department.optional(),
});

export type PersonInput = z.infer<typeof personCreateSchema>;

export type Person = {
  id: string;
  fullName: string;
  email: string;
  department: Department;
  laptopCount: number;
  seatCount: number;
};
