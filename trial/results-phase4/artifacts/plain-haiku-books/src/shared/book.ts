import { z } from "zod";

// The rules for a book, used by the server (request bodies) and the UI (forms).
export const bookFields = {
  title: z.string().trim().min(1, "title is required"),
  author: z.string().trim().min(1, "author is required"),
  isbn: z.string().trim().min(1, "isbn is required"),
  price: z.number({ error: "price must be a number" }).min(0, "price must be 0 or more"),
};

export const bookSchema = z.object(bookFields);
export const bookPatchSchema = z.object(bookFields).partial();

export type BookInput = z.infer<typeof bookSchema>;
export type Book = BookInput & { id: string };
