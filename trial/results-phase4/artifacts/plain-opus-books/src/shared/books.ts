import { z } from "zod";

function requiredText(label: string) {
  return z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`);
}

export const bookInput = z.object({
  title: requiredText("Title"),
  author: requiredText("Author"),
  isbn: requiredText("ISBN"),
  price: z
    .number({ error: "Price must be a number" })
    .finite("Price must be a number")
    .min(0, "Price must be 0 or more"),
});

export const bookPatch = bookInput.partial();

export type BookInput = z.infer<typeof bookInput>;

export type Book = BookInput & { id: string };

export const bookFields = ["title", "author", "isbn", "price"] as const;
export type BookField = (typeof bookFields)[number];
