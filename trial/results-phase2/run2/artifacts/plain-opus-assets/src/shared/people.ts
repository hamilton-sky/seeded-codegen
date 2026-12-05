import { z } from "zod";
import { text } from "./common.ts";

export const departments = ["engineering", "sales", "finance", "operations"] as const;
export type Department = (typeof departments)[number];

const fields = {
  fullName: text(2, 100),
  email: z.email({ error: "must be a valid email address" }).max(254),
  department: z.enum(departments, { error: `must be one of ${departments.join(", ")}` }),
};

export const personCreate = z.object(fields);
export const personPatch = z.object(fields).partial();

export type PersonInput = z.infer<typeof personCreate>;

export type Person = {
  id: string;
  fullName: string;
  email: string;
  department: Department;
  laptopCount: number;
  seatCount: number;
};
