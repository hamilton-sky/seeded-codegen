import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, eq, ne } from "drizzle-orm";
import { books } from "../db/books.ts";
import type { Db } from "../db/client.ts";
import { bookInput, bookPatch, type Book } from "../shared/books.ts";
import { HttpError, zodMessage } from "./errors.ts";

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

const isbnTaken = (isbn: string) => new HttpError(409, `conflict: a book with ISBN ${isbn} already exists`);

export function booksRouter(db: Db): Router {
  const router = Router();

  async function findBook(id: string): Promise<Book> {
    const [row] = await db.select().from(books).where(eq(books.id, id));
    if (!row) throw new HttpError(404, "not found: book does not exist");
    return row;
  }

  async function ensureIsbnFree(isbn: string, exceptId?: string): Promise<void> {
    const cond = exceptId ? and(eq(books.isbn, isbn), ne(books.id, exceptId)) : eq(books.isbn, isbn);
    const [row] = await db.select({ id: books.id }).from(books).where(cond);
    if (row) throw isbnTaken(isbn);
  }

  router.get("/", async (req, res) => {
    const author = req.query.author;
    if (author !== undefined && typeof author !== "string") {
      throw new HttpError(400, "bad request: author must be a single value");
    }
    const rows =
      author !== undefined
        ? await db.select().from(books).where(eq(books.author, author)).orderBy(books.title)
        : await db.select().from(books).orderBy(books.title);
    res.json(rows);
  });

  router.post("/", async (req, res) => {
    const parsed = bookInput.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, `bad request: ${zodMessage(parsed.error)}`);
    await ensureIsbnFree(parsed.data.isbn);
    const row: Book = { id: randomUUID(), ...parsed.data };
    try {
      await db.insert(books).values(row);
    } catch (err) {
      if (isUniqueViolation(err)) throw isbnTaken(row.isbn);
      throw err;
    }
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await findBook(req.params.id));
  });

  async function update(id: string, body: unknown, partial: boolean): Promise<Book> {
    const current = await findBook(id);
    const parsed = (partial ? bookPatch : bookInput).safeParse(body);
    if (!parsed.success) throw new HttpError(400, `bad request: ${zodMessage(parsed.error)}`);
    const next: Book = { ...current, ...parsed.data, id };
    if (next.isbn !== current.isbn) await ensureIsbnFree(next.isbn, id);
    try {
      await db
        .update(books)
        .set({ title: next.title, author: next.author, isbn: next.isbn, price: next.price })
        .where(eq(books.id, id));
    } catch (err) {
      if (isUniqueViolation(err)) throw isbnTaken(next.isbn);
      throw err;
    }
    return next;
  }

  router.put("/:id", async (req, res) => {
    res.json(await update(req.params.id, req.body, false));
  });

  router.patch("/:id", async (req, res) => {
    res.json(await update(req.params.id, req.body, true));
  });

  router.delete("/:id", async (req, res) => {
    await findBook(req.params.id);
    await db.delete(books).where(eq(books.id, req.params.id));
    res.status(204).end();
  });

  return router;
}
