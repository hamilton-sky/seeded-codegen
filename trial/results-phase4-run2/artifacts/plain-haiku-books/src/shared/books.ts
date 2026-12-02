import { z } from "zod";

// Shared by the server (request checks) and the UI (form checks).
export const bookFields = {
  title: z.string().min(1, "title is required"),
  author: z.string().min(1, "author is required"),
  isbn: z.string().min(1, "isbn is required"),
  price: z.number().min(0, "price must be 0 or more"),
};

export const bookCreate = z.object(bookFields);
export const bookUpdate = z.object(bookFields).partial();

export type BookInput = z.infer<typeof bookCreate>;
export type BookChanges = z.infer<typeof bookUpdate>;
