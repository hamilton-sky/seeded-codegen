import { z } from "zod";

export const volunteerFields = {
  fullName: z
    .string({ error: "Full name is required" })
    .trim()
    .min(2, "Full name must be 2 to 100 characters")
    .max(100, "Full name must be 2 to 100 characters"),
  phone: z
    .string({ error: "Phone is required" })
    .trim()
    .min(1, "Phone is required")
    .max(40, "Phone is too long")
    .regex(/^\+?[0-9][0-9 ().\-]*$/, "Phone must be a phone number"),
  email: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.email("Email must be an email address").nullable().optional(),
  ),
  userName: z
    .string({ error: "User name is required" })
    .trim()
    .min(1, "User name is required")
    .max(100, "User name must be at most 100 characters"),
};

export const volunteerCreate = z.object(volunteerFields);
export const volunteerUpdate = z.object(volunteerFields).partial();

export type VolunteerCreate = z.infer<typeof volunteerCreate>;
export type VolunteerUpdate = z.infer<typeof volunteerUpdate>;

export type Volunteer = {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  userName: string;
  shiftCount: number;
  shiftIds: string[];
  shifts: { id: string; title: string; startsAt: string; endsAt: string }[];
};
