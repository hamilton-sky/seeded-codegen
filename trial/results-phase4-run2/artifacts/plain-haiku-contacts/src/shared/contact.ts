import { z } from "zod";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WHOLE = /^\d+$/;

// The body of POST /contacts. Shared by the server and the UI form.
export const ContactInput = z.object({
  name: z.string().trim().min(1, "name is required"),
  email: z.string().trim().regex(EMAIL, "email must look like name@domain.tld"),
  phone: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value : undefined)),
});
export type ContactInput = z.infer<typeof ContactInput>;

// The query of GET /contacts: limit (0..100, default 20) and offset (0 or more, default 0).
export const ContactListQuery = z
  .object({
    limit: z
      .string()
      .regex(WHOLE, "limit must be a whole number of 0 or more")
      .refine((value) => Number(value) <= 100, "limit must be at most 100")
      .optional(),
    offset: z
      .string()
      .regex(WHOLE, "offset must be a whole number of 0 or more")
      .refine((value) => Number.isSafeInteger(Number(value)), "offset is too large")
      .optional(),
  })
  .transform((query) => ({
    limit: query.limit === undefined ? undefined : Number(query.limit),
    offset: query.offset === undefined ? undefined : Number(query.offset),
  }));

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
