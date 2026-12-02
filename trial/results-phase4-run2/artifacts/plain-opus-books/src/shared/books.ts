import { z } from "zod";

const requiredText = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, { error: `${label} is required` });

export const bookInputSchema = z.object({
  title: requiredText("Title"),
  author: requiredText("Author"),
  isbn: requiredText("Isbn"),
  price: z
    .number({
      error: (issue) =>
        issue.input === undefined ? "Price is required" : "Price must be a number",
    })
    .finite({ error: "Price must be a number" })
    .min(0, { error: "Price must be 0 or more" }),
});

/** A change: any subset of the fields, each following the same rules. */
export const bookPatchSchema = bookInputSchema.partial();

export type BookInput = z.infer<typeof bookInputSchema>;

export type Book = BookInput & { id: string };

export const bookFields = ["title", "author", "isbn", "price"] as const;
export type BookField = (typeof bookFields)[number];

/** Turns the text typed into the price box into what the schema checks. */
export function parsePriceText(text: string): unknown {
  const t = text.trim();
  if (t === "") return undefined;
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return Number(t);
  return t;
}

/** The first issue as one message, for a 400 answer. */
export function firstIssueMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid input";
  return issue.message;
}
