import { z } from "zod";

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]+$/;

export const contactInputSchema = z.object({
  name: z
    .string({ error: "Name is required" })
    .trim()
    .min(1, { error: "Name is required" }),
  email: z
    .string({ error: "Email is required" })
    .trim()
    .min(1, { error: "Email is required" })
    .regex(EMAIL_PATTERN, { error: "Email must be a valid email address" }),
  phone: z
    .string({ error: "Phone must be text" })
    .trim()
    .nullish()
    .transform((value) => (value ? value : null)),
});

export type ContactInput = z.input<typeof contactInputSchema>;

export type Contact = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
};

export type ContactPage = {
  items: Contact[];
  total: number;
};

const wholeNumber = (label: string) =>
  z
    .string()
    .regex(/^\d+$/, { error: `${label} must be a whole number of 0 or more` })
    .transform((value) => Number(value));

export const contactListQuerySchema = z.object({
  limit: wholeNumber("limit")
    .refine((value) => value <= 100, { error: "limit must be at most 100" })
    .optional()
    .default(20),
  offset: wholeNumber("offset").optional().default(0),
});

export const PAGE_SIZE = 20;
