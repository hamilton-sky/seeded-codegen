import { eq } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { books, type Book } from "../db/schema.ts";
import { bookCreate, bookUpdate, type BookChanges } from "../shared/books.ts";
import { HttpError, badRequestFrom, isUniqueViolation } from "./errors.ts";

const ISBN_TAKEN = "a book with this isbn already exists";

function toJson(row: Book) {
  return { id: row.id, title: row.title, author: row.author, isbn: row.isbn, price: row.price };
}

async function findBook(db: Db, id: string): Promise<Book> {
  const [row] = await db.select().from(books).where(eq(books.id, id));
  if (!row) throw new HttpError(404, "not found");
  return row;
}

async function assertIsbnFree(db: Db, isbn: string, exceptId?: string): Promise<void> {
  const [clash] = await db.select({ id: books.id }).from(books).where(eq(books.isbn, isbn));
  if (clash && clash.id !== exceptId) throw new HttpError(409, ISBN_TAKEN);
}

async function saveChanges(db: Db, id: string, changes: BookChanges): Promise<Book> {
  const current = await findBook(db, id);
  if (changes.isbn !== undefined) await assertIsbnFree(db, changes.isbn, id);
  if (Object.keys(changes).length === 0) return current;
  try {
    const [row] = await db.update(books).set(changes).where(eq(books.id, id)).returning();
    if (!row) throw new HttpError(404, "not found");
    return row;
  } catch (err) {
    if (isUniqueViolation(err)) throw new HttpError(409, ISBN_TAKEN);
    throw err;
  }
}

export function booksRouter(db: Db): Router {
  const router = Router();

  // Express 5 forwards rejected promises from handlers to the error handler.
  router.get("/", async (req, res) => {
    const author = req.query.author;
    const rows =
      typeof author === "string"
        ? await db.select().from(books).where(eq(books.author, author))
        : await db.select().from(books);
    res.json(rows.map(toJson));
  });

  router.post("/", async (req, res) => {
    const parsed = bookCreate.safeParse(req.body);
    if (!parsed.success) throw badRequestFrom(parsed.error);
    await assertIsbnFree(db, parsed.data.isbn);
    try {
      const [row] = await db.insert(books).values({ id: randomUUID(), ...parsed.data }).returning();
      if (!row) throw new Error("insert returned no row");
      res.status(201).json(toJson(row));
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, ISBN_TAKEN);
      throw err;
    }
  });

  router.get("/:id", async (req, res) => {
    res.json(toJson(await findBook(db, req.params.id)));
  });

  // PUT and PATCH both accept any subset of the fields; each given field must pass the same rules.
  const change = async (req: Request, res: Response) => {
    const parsed = bookUpdate.safeParse(req.body);
    if (!parsed.success) throw badRequestFrom(parsed.error);
    const row = await saveChanges(db, req.params.id, parsed.data);
    res.json(toJson(row));
  };
  router.put("/:id", change);
  router.patch("/:id", change);

  router.delete("/:id", async (req, res) => {
    const removed = await db.delete(books).where(eq(books.id, req.params.id)).returning({ id: books.id });
    if (removed.length === 0) throw new HttpError(404, "not found");
    res.status(204).end();
  });

  return router;
}
