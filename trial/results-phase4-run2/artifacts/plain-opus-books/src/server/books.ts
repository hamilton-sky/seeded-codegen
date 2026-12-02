import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { books, type BookRow } from "../db/books.ts";
import {
  bookInputSchema,
  bookPatchSchema,
  firstIssueMessage,
  type Book,
} from "../shared/books.ts";
import { HttpError, isUniqueViolation } from "./errors.ts";

function toBook(row: BookRow): Book {
  return { id: row.id, title: row.title, author: row.author, isbn: row.isbn, price: row.price };
}

const isbnTaken = (isbn: string) => new HttpError(409, `A book with ISBN ${isbn} already exists`);
const notFound = () => new HttpError(404, "Book not found");

export function booksRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const author = typeof req.query.author === "string" ? req.query.author : undefined;
    const rows = await db
      .select()
      .from(books)
      .where(author !== undefined && author !== "" ? eq(books.author, author) : undefined)
      .orderBy(asc(books.seq));
    res.json(rows.map(toBook));
  });

  router.post("/", async (req, res) => {
    const parsed = bookInputSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, firstIssueMessage(parsed.error));
    const input = parsed.data;
    const [existing] = await db.select({ id: books.id }).from(books).where(eq(books.isbn, input.isbn));
    if (existing) throw isbnTaken(input.isbn);
    try {
      const [row] = await db
        .insert(books)
        .values({ id: randomUUID(), ...input })
        .returning();
      res.status(201).json(toBook(row!));
    } catch (err) {
      if (isUniqueViolation(err)) throw isbnTaken(input.isbn);
      throw err;
    }
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(books).where(eq(books.id, req.params.id));
    if (!row) throw notFound();
    res.json(toBook(row));
  });

  const update = (partial: boolean) =>
    async (req: import("express").Request<{ id: string }>, res: import("express").Response) => {
      const [current] = await db.select().from(books).where(eq(books.id, req.params.id));
      if (!current) throw notFound();
      const parsed = (partial ? bookPatchSchema : bookInputSchema).safeParse(req.body);
      if (!parsed.success) throw new HttpError(400, firstIssueMessage(parsed.error));
      const next = { ...toBook(current), ...parsed.data };
      const [clash] = await db
        .select({ id: books.id })
        .from(books)
        .where(and(eq(books.isbn, next.isbn), ne(books.id, current.id)));
      if (clash) throw isbnTaken(next.isbn);
      try {
        const [row] = await db
          .update(books)
          .set({ title: next.title, author: next.author, isbn: next.isbn, price: next.price })
          .where(eq(books.id, current.id))
          .returning();
        res.json(toBook(row!));
      } catch (err) {
        if (isUniqueViolation(err)) throw isbnTaken(next.isbn);
        throw err;
      }
    };

  // PUT is accepted with all fields or only some; PATCH likewise. The merged result must pass the rules.
  router.put("/:id", update(true));
  router.patch("/:id", update(true));

  router.delete("/:id", async (req, res) => {
    const deleted = await db.delete(books).where(eq(books.id, req.params.id)).returning({ id: books.id });
    if (deleted.length === 0) throw notFound();
    res.status(204).end();
  });

  return router;
}
