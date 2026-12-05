import { z } from "zod";

const PHONE = /^\+?[0-9][0-9 ()\-.]{3,28}[0-9]$/;

export const volunteerFields = {
  fullName: z
    .string({ error: "Full name is required" })
    .trim()
    .min(2, { error: "Full name must be 2 to 100 characters" })
    .max(100, { error: "Full name must be 2 to 100 characters" }),
  phone: z
    .string({ error: "Phone is required" })
    .trim()
    .min(1, { error: "Phone is required" })
    .regex(PHONE, { error: "Phone must be a phone number" }),
  email: z
    .union([z.literal(""), z.email({ error: "Email must be an email address" })], {
      error: "Email must be an email address",
    })
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  userName: z
    .string({ error: "User name is required" })
    .trim()
    .min(1, { error: "User name is required" })
    .max(100, { error: "User name must be at most 100 characters" }),
};

export const volunteerCreate = z.object(volunteerFields);
export const volunteerUpdate = z.object({
  fullName: volunteerFields.fullName.optional(),
  phone: volunteerFields.phone.optional(),
  email: volunteerFields.email,
  userName: volunteerFields.userName.optional(),
});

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
};
