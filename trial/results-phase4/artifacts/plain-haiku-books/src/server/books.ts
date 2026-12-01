import { randomUUID } from "node:crypto";
import express from "express";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { books } from "../db/schema.ts";
import { bookPatchSchema, bookSchema } from "../shared/book.ts";
import type { Book, BookInput } from "../shared/book.ts";
import { HttpError, isUniqueViolation, parseBody } from "./errors.ts";

export function booksRouter(db: Db): express.Router {
  const router = express.Router();

  async function findById(id: string): Promise<Book> {
    const [row] = await db.select().from(books).where(eq(books.id, id));
    if (!row) throw new HttpError(404, "not found");
    return row;
  }

  // The ISBN is taken by another book when some row other than `exceptId` has it.
  async function assertIsbnFree(isbn: string, exceptId: string | null): Promise<void> {
    const [other] = await db.select({ id: books.id }).from(books).where(eq(books.isbn, isbn));
    if (other && other.id !== exceptId) throw new HttpError(409, "isbn already in use");
  }

  async function writeChanges(id: string, changes: Partial<BookInput>): Promise<Book> {
    if (Object.keys(changes).length > 0) {
      try {
        await db.update(books).set(changes).where(eq(books.id, id));
      } catch (err) {
        if (isUniqueViolation(err)) throw new HttpError(409, "isbn already in use");
        throw err;
      }
    }
    return findById(id);
  }

  router.get("/", async (req, res) => {
    const author = req.query.author;
    if (author !== undefined && typeof author !== "string") {
      throw new HttpError(400, "bad request: author must be given once");
    }
    const rows =
      author === undefined
        ? await db.select().from(books)
        : await db.select().from(books).where(eq(books.author, author));
    res.json(rows);
  });

  router.post("/", async (req, res) => {
    const input = parseBody(bookSchema, req.body);
    await assertIsbnFree(input.isbn, null);
    const book: Book = { id: randomUUID(), ...input };
    try {
      await db.insert(books).values(book);
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "isbn already in use");
      throw err;
    }
    res.status(201).json(book);
  });

  router.get("/:id", async (req, res) => {
    res.json(await findById(req.params.id));
  });

  // PUT takes the whole book, with the same rules as creating one.
  router.put("/:id", async (req, res) => {
    const id = req.params.id;
    const input = parseBody(bookSchema, req.body);
    await findById(id);
    await assertIsbnFree(input.isbn, id);
    res.json(await writeChanges(id, input));
  });

  // PATCH takes any of the details, each checked with the same rules.
  router.patch("/:id", async (req, res) => {
    const id = req.params.id;
    const changes = parseBody(bookPatchSchema, req.body);
    await findById(id);
    if (changes.isbn !== undefined) await assertIsbnFree(changes.isbn, id);
    res.json(await writeChanges(id, changes));
  });

  router.delete("/:id", async (req, res) => {
    const id = req.params.id;
    const row = await findById(id);
    await db.delete(books).where(eq(books.id, id));
    res.json(row);
  });

  return router;
}
