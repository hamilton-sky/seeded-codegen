import { z } from "zod";

const fullName = z
  .string({ error: "Full name is required" })
  .trim()
  .min(2, { error: "Full name must be 2 to 100 characters" })
  .max(100, { error: "Full name must be 2 to 100 characters" });

const phone = z
  .string({ error: "Phone is required" })
  .trim()
  .min(1, { error: "Phone is required" })
  .regex(/^\+?[0-9][0-9 ()\-.]{3,24}$/, { error: "Phone must be a phone number, such as +44 7700 900123" })
  .refine((v) => v.replace(/\D/g, "").length >= 4 && v.replace(/\D/g, "").length <= 20, {
    error: "Phone must be a phone number, such as +44 7700 900123",
  });

const email = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z
    .email({ error: "Email must be an email address" })
    .max(254, { error: "Email is too long" })
    .nullable()
    .optional(),
);

const userName = z
  .string({ error: "User name is required" })
  .trim()
  .min(1, { error: "User name is required" })
  .max(100, { error: "User name must be at most 100 characters" });

export const volunteerCreateSchema = z.object({ fullName, phone, email, userName });
export const volunteerUpdateSchema = z.object({
  fullName: fullName.optional(),
  phone: phone.optional(),
  email,
  userName: userName.optional(),
});

export type VolunteerCreate = z.infer<typeof volunteerCreateSchema>;
export type VolunteerUpdate = z.infer<typeof volunteerUpdateSchema>;

export type Volunteer = {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  userName: string;
  shiftCount: number;
  shiftIds: string[];
};
