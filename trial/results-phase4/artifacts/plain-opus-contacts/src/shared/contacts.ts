import { z } from "zod";

export const contactInput = z.object({
  name: z.string({ error: "Name is required" }).trim().min(1, { error: "Name is required" }),
  email: z
    .string({ error: "Email is required" })
    .trim()
    .min(1, { error: "Email is required" })
    .regex(/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]+$/, { error: "Email must be a valid email address" }),
  phone: z
    .string({ error: "Phone must be text" })
    .trim()
    .nullish()
    .transform((v) => (v ? v : null)),
});

export type ContactInput = z.input<typeof contactInput>;

export type Contact = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
};

export type ContactPage = {
  items: Contact[];
  total: number;
  limit: number;
  offset: number;
};

const nonNegInt = (label: string) =>
  z
    .string()
    .regex(/^\d+$/, { error: `${label} must be a whole number of 0 or more` })
    .transform((v) => Number(v));

export const listQuery = z.object({
  limit: nonNegInt("limit")
    .refine((n) => n <= 100, { error: "limit must not be over 100" })
    .optional()
    .default(20),
  offset: nonNegInt("offset").optional().default(0),
});

export const contactFields = ["name", "email", "phone"] as const;
