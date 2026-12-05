import { z } from "zod";

const volunteerFields = {
  fullName: z
    .string({ error: "fullName is required" })
    .trim()
    .min(2, "fullName must be 2 to 100 characters")
    .max(100, "fullName must be 2 to 100 characters"),
  phone: z
    .string({ error: "phone is required" })
    .trim()
    .min(1, "phone is required")
    .max(40, "phone must be at most 40 characters"),
  email: z
    .union([z.email({ error: "email must be an email address" }), z.literal("")])
    .optional(),
  userName: z
    .string({ error: "userName is required" })
    .trim()
    .min(1, "userName is required")
    .max(64, "userName must be at most 64 characters"),
};

export const volunteerCreate = z.object(volunteerFields);
export const volunteerPatch = z.object(volunteerFields).partial();
export type VolunteerCreate = z.infer<typeof volunteerCreate>;
