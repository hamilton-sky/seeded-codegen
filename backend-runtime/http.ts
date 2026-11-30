// The app's HTTP error handling: every error leaves as JSON `{"error": "<message>"}`. Copied as is into every
// generated app (src/server/http.ts). This is the first code a hostile request meets: no stack trace, SQL or
// driver message ever goes into a response body.
import type { ErrorRequestHandler, RequestHandler, RequestParamHandler } from "express";
import type { z } from "zod";

/** An error whose message is safe to show the caller, with the HTTP status (400 to 599) to answer with. */
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    if (!Number.isInteger(status) || status < 400 || status > 599) throw new RangeError(`HttpError status must be 400 to 599; got ${status}`);
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

/** Mounted after every router: any route nobody answered, `GET /` included. */
export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: "not found" });
};

/** The row a lookup found, or a 404 naming what was looked for. */
export function found<T>(row: T | undefined, what: string): T {
  if (row === undefined) throw new HttpError(404, `${what} not found`);
  return row;
}

/**
 * `router.param("id", idParam("Author"))`: an id holding NUL cannot be a row (Postgres text cannot store NUL,
 * and the query would fail), so it is that resource's 404 before any query runs.
 */
export function idParam(what: string): RequestParamHandler {
  return (_req, _res, next, id: unknown) => {
    next(typeof id === "string" && id.includes("\0") ? new HttpError(404, `${what} not found`) : undefined);
  };
}

/** A request body as a plain object: no body (or no JSON content type) is `{}`; an array, null or a scalar is a 400. */
function bodyObject(body: unknown): Record<string, unknown> {
  if (body === undefined) return {};
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new HttpError(400, "the body must be a JSON object");
  return body as Record<string, unknown>;
}

/** Parses a request body with a zod schema; the first issue's message becomes a 400. */
export function validate<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(bodyObject(body));
  if (!result.success) throw new HttpError(400, result.error.issues[0]?.message ?? "the body is not valid");
  return result.data;
}

/** A counter's input: `body[key]` must be a whole number, else a 400. */
export function integerInput(body: unknown, key: string): number {
  const object = bodyObject(body);
  const value = Object.hasOwn(object, key) ? object[key] : undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) throw new HttpError(400, `${key} must be an integer`);
  return value;
}

/** The Postgres error codes a caller can cause, and the status each one answers with. */
const DB_STATUS: Record<string, number> = { "23505": 409, "23001": 409, "23503": 400, "23514": 400, "22021": 400, "22P05": 400 };

/**
 * The status for a Postgres code: one listed above, or 400 for any data exception (class 22: a value the
 * database cannot take) or program limit (class 54: a value too large, such as a unique text too long to index).
 */
const dbStatus = (code: string): number | undefined =>
  Object.hasOwn(DB_STATUS, code) ? DB_STATUS[code] : /^(22|54)[0-9A-Z]{3}$/.test(code) ? 400 : undefined;

type DbError = { code?: unknown; detail?: unknown; table?: unknown; constraint?: unknown };

/** The driver error drizzle wraps (`error.cause`), or the error itself, when it carries a Postgres code we map. */
function dbError(err: unknown): (DbError & { code: string }) | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const cause = (err as { cause?: unknown }).cause;
  const inner = typeof cause === "object" && cause !== null && typeof (cause as DbError).code === "string" ? (cause as DbError) : (err as DbError);
  return typeof inner.code === "string" && dbStatus(inner.code) !== undefined ? (inner as DbError & { code: string }) : undefined;
}

/** Only SQL identifiers are taken from the driver's error, never values or SQL text. */
const ident = (v: unknown, re: RegExp): string | undefined => {
  const m = typeof v === "string" ? re.exec(v) : null;
  return m?.[1] !== undefined && /^[a-z][a-z0-9_]*$/.test(m[1]) ? m[1] : undefined;
};
/** `team_id` -> `teamId` (the generator's column names are the field names in snake case). */
const fieldName = (column: string): string => column.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
/** `head_coaches` -> `head-coaches` (the generator's table names are the resource paths with `_` for `-`). */
const pathName = (table: string): string => table.replace(/_/g, "-");

/** A message for a mapped database error that names the field or resource when the error tells it. */
function dbMessage(e: DbError & { code: string }): string {
  const column = ident(e.detail, /^Key \(([^)]*)\)=/);
  switch (e.code) {
    case "23505":
      return column ? `${fieldName(column)} must be unique` : "a value that must be unique is already taken";
    case "23503": {
      const parent = ident(e.detail, /is not present in table "([^"]*)"/);
      return column ? `${fieldName(column)} does not match an existing row${parent ? ` in ${pathName(parent)}` : ""}` : "a reference does not match an existing row";
    }
    case "22021":
    case "22P05":
      return "a text value holds a character the database cannot store";
    case "23514": {
      const table = ident(e.table, /^(.*)$/);
      const name = table ? ident(e.constraint, new RegExp(`^${table}_(.*)_(?:min|max)$`)) : undefined;
      return name ? `${fieldName(name)} is out of range` : "a value is out of range";
    }
    case "54000": {
      const table = ident(e.table, /^(.*)$/);
      const name = table ? ident(e.constraint, new RegExp(`^${table}_(.*)_unique$`)) : undefined;
      return name ? `${fieldName(name)} is too long` : "a value is too long";
    }
    case "23001": {
      const child = ident(e.detail, /is still referenced from table "([^"]*)"/) ?? ident(e.table, /^(.*)$/);
      return child ? `the row still has ${pathName(child)}; delete them first` : "the row is still referenced by other rows";
    }
    default:
      return e.code.startsWith("54") ? "a value is too large for the database" : "a value is not valid for the database";
  }
}

/** express.json() marks a body it cannot parse with this type (and status 400). */
const isJsonParseError = (err: unknown): boolean =>
  typeof err === "object" && err !== null && (err as { type?: unknown }).type === "entity.parse.failed";

/**
 * express.json() marks the other failures to read a body that are the caller's fault (too large, bad
 * compression, unsupported charset) as `expose: true` with a 4xx status. Their own message is not passed on.
 */
const clientBodyStatus = (err: unknown): number | undefined => {
  if (typeof err !== "object" || err === null) return undefined;
  const { expose, status } = err as { expose?: unknown; status?: unknown };
  return expose === true && typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 499 ? status : undefined;
};

/** Express's router marks a URL param it cannot percent-decode (`/items/%ZZ`) as a URIError with status 400. */
const isBadUrlParam = (err: unknown): boolean => err instanceof URIError && (err as { status?: unknown }).status === 400;

/**
 * Mounted last. HttpError -> its status and message; a database error the caller caused (unique 23505 and
 * restrict 23001 -> 409, foreign key 23503, check 23514, any data exception 22xxx and any program limit 54xxx
 * -> 400) -> that status with a message naming the field or resource; a body that is not JSON -> 400; a URL param that cannot be decoded -> 400; a body that cannot be read through
 * the caller's fault -> its 4xx status; anything else -> logged and 500.
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof HttpError) {
    if (err.status >= 500) console.error(err);
    res.status(err.status).json({ error: err.message });
    return;
  }
  const db = dbError(err);
  if (db) {
    res.status(dbStatus(db.code)!).json({ error: dbMessage(db) });
    return;
  }
  if (isJsonParseError(err)) {
    res.status(400).json({ error: "the body is not valid JSON" });
    return;
  }
  if (isBadUrlParam(err)) {
    res.status(400).json({ error: "the URL is not valid" });
    return;
  }
  const status = clientBodyStatus(err);
  if (status !== undefined) {
    res.status(status).json({ error: status === 413 ? "the body is too large" : "the body could not be read" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "internal error" });
};
