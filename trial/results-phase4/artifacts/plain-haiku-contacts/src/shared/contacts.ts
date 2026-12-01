import { z } from "zod";

// Shared by the server and the UI, so both check the same rules.

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export interface Contact {
  id: string;
  name: string;
  email: string;
  phone: string | null;
}

export interface ContactPage {
  items: Contact[];
  total: number;
  limit: number;
  offset: number;
}

export const contactInputSchema = z.object({
  name: z.string({ error: "name is required" }).trim().min(1, "name must not be blank"),
  email: z
    .string({ error: "email is required" })
    .trim()
    .regex(EMAIL_PATTERN, "email must look like something@something.tld"),
  phone: z.string().trim().nullish(),
});

export type ContactInput = z.infer<typeof contactInputSchema>;

function wholeNumber(name: string) {
  const message = `${name} must be a whole number of 0 or more`;
  return z
    .string({ error: message })
    .regex(/^\d+$/, message)
    .transform((value) => Number(value));
}

// Query string for GET /contacts: ?limit=<0..100>&offset=<0 or more>.
export const listQuerySchema = z
  .object({
    limit: wholeNumber("limit")
      .refine((n) => n <= MAX_PAGE_SIZE, `limit must be ${MAX_PAGE_SIZE} or less`)
      .optional(),
    offset: wholeNumber("offset").optional(),
  })
  .transform((query) => ({
    limit: query.limit ?? DEFAULT_PAGE_SIZE,
    offset: query.offset ?? 0,
  }));
