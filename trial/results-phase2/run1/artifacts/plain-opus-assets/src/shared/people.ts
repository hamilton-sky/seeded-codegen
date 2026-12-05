import { z } from "zod";
import { boundedText } from "./common.ts";

export const departments = ["engineering", "sales", "finance", "operations"] as const;
export type Department = (typeof departments)[number];

export const personCreate = z.object({
  fullName: boundedText("Full name", 2, 100),
  email: z
    .string({ error: "Email is required" })
    .trim()
    .max(254, "Email is too long")
    .pipe(z.email({ error: "Email must be a valid email address" })),
  department: z.enum(departments, {
    error: "Department must be one of engineering, sales, finance, operations",
  }),
});

export const personUpdate = personCreate.partial();

export type PersonInput = z.infer<typeof personCreate>;

export type Person = PersonInput & {
  id: string;
  laptopCount: number;
  seatCount: number;
};
