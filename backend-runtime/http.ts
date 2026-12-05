// The app's HTTP error handling: every error leaves as JSON `{"error": "<message>"}`, plus `"field": "<name>"` when the
// message is about one field of the body (so a form can show it beside its control). Copied as is into every
// generated app (src/server/http.ts). This is the first code a hostile request meets: no stack trace, SQL or
// driver message ever goes into a response body.
import type { ErrorRequestHandler, RequestHandler, RequestParamHandler } from "express";
import type { z } from "zod";

/** An error whose message is safe to show the caller, with the HTTP status (400 to 599) to answer with. */
export class HttpError extends Error {
  readonly status: number;
  /** The field of the body the message is about, when it is about one. */
  readonly field: string | undefined;

  constructor(status: number, message: string, field?: string) {
    if (!Number.isInteger(status) || status < 400 || status > 599) throw new RangeError(`HttpError status must be 400 to 599; got ${status}`);
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.field = field;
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
export function idParam(what: string, kind: "text" | "uuid" | "integer" = "text"): RequestParamHandler {
  // An integer or a uuid key cannot hold anything else: a value of another shape is that resource's 404 too (the database would answer 22P02).
  const shape = kind === "integer" ? /^(0|[1-9][0-9]{0,9})$/ : kind === "uuid" ? /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/ : null;
  return (_req, _res, next, id: unknown) => {
    const bad = typeof id === "string" && (id.includes("\0") || (shape !== null && !shape.test(id)));
    next(bad ? new HttpError(404, `${what} not found`) : undefined);
  };
}

/** Leaves the named keys out of every JSON answer of a router (a list's `items` too): what a deprecated field keeps in the database but no longer shows. */
export function hideFields(names: readonly string[]): RequestHandler {
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip);
    if (typeof value !== "object" || value === null || value instanceof Date) return value;
    return Object.fromEntries(Object.entries(value).filter(([key]) => !names.includes(key)).map(([key, v]) => [key, key === "items" ? strip(v) : v]));
  };
  return (_req, res, next) => {
    const json = res.json.bind(res);
    res.json = (body?: unknown) => json(strip(body));
    next();
  };
}

/** A request body as a plain object: no body (or no JSON content type) is `{}`; an array, null or a scalar is a 400. */
function bodyObject(body: unknown): Record<string, unknown> {
  if (body === undefined) return {};
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new HttpError(400, "the body must be a JSON object");
  return body as Record<string, unknown>;
}

/** Parses a request body with a zod schema; the first issue's message becomes a 400, naming the field it is about. */
export function validate<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(bodyObject(body));
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue?.path[0];
    throw new HttpError(400, issue?.message ?? "the body is not valid", typeof field === "string" ? field : undefined);
  }
  return result.data;
}

/** `bump-up` or `bumpUp` as a label: `Bump up`. */
const sentence = (name: string): string => {
  const words = name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** A counter's input: `body[key]` must be a whole number, else a 400. */
export function integerInput(body: unknown, key: string): number {
  const object = bodyObject(body);
  const value = Object.hasOwn(object, key) ? object[key] : undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) throw new HttpError(400, `${sentence(key)} must be a whole number`, key);
  return value;
}

/** What the database says about a constraint the caller broke, in the app's words: the message and the field it is about. */
export type DbMessage = { message: string; field?: string };

/**
 * The generated app's messages for its constraints, by key: `check:<constraint>` for a CHECK, `unique:<table>.<column>`
 * and `fk:<table>.<column>` (registered by createApp from src/db/messages.ts). A constraint without an entry gets the
 * generic message below.
 */
const dbMessages = new Map<string, DbMessage>();
export function registerDbMessages(entries: Record<string, DbMessage>): void {
  for (const [key, value] of Object.entries(entries)) dbMessages.set(key, value);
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
  return m?.[1] !== undefined && /^[A-Za-z_][A-Za-z0-9_]*$/.test(m[1]) ? m[1] : undefined;
};
/** `team_id` -> `teamId` (the generator's column names are the field names in snake case). */
const fieldName = (column: string): string => column.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
/** `head_coaches` -> `head-coaches` (the generator's table names are the resource paths with `_` for `-`). */
const pathName = (table: string): string => table.replace(/_/g, "-");

/** The generated message for `key`, if the app has one. */
const known = (key: string | undefined): DbMessage | undefined => (key === undefined ? undefined : dbMessages.get(key));

/** A message for a mapped database error that names the field or resource when the error tells it. */
function dbMessage(e: DbError & { code: string }): DbMessage {
  // A unique value per workspace is the key (workspace_id, <column>): the column is the one the person typed. Postgres quotes a name that has capitals ("EMAIL_ADDR").
  const column = ident(e.detail, /^Key \((?:"?workspace_id"?, )?"?([^)"]*)"?\)=/);
  const table = ident(e.table, /^(.*)$/);
  switch (e.code) {
    case "23505": {
      // A unique index over several columns, an expression or a condition is named in the error (`constraint`).
      const index = ident(e.constraint, /^(.*)$/);
      return (
        known(index ? `unique:${index}` : undefined) ??
        known(table && column ? `unique:${table}.${column}` : undefined) ??
        (column ? { message: `${sentence(fieldName(column))} is already taken`, field: fieldName(column) } : { message: "A value that must be unique is already taken" })
      );
    }
    case "23503": {
      const parent = ident(e.detail, /is not present in table "([^"]*)"/);
      return (
        known(table && column ? `fk:${table}.${column}` : undefined) ??
        (column ? { message: `${sentence(fieldName(column))} does not match an existing row${parent ? ` in ${pathName(parent)}` : ""}`, field: fieldName(column) } : { message: "A reference does not match an existing row" })
      );
    }
    case "22021":
    case "22P05":
      return { message: "A text value holds a character the database cannot store" };
    case "23514": {
      const constraint = ident(e.constraint, /^(.*)$/);
      return known(constraint ? `check:${constraint}` : undefined) ?? { message: "A value is out of range" };
    }
    case "54000": {
      const name = table ? ident(e.constraint, new RegExp(`^${table}_(?:workspace_id_)?(.*)_unique$`)) : undefined;
      return name ? { message: `${sentence(fieldName(name))} is too long`, field: fieldName(name) } : { message: "A value is too long" };
    }
    case "23001": {
      const child = ident(e.detail, /is still referenced from table "([^"]*)"/) ?? table;
      return { message: child ? `This can't be deleted while it still has ${pathName(child).replace(/-/g, " ")}` : "This can't be deleted while other records depend on it" };
    }
    default:
      return { message: e.code.startsWith("54") ? "A value is too large for the database" : "A value is not valid for the database" };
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
    res.status(err.status).json(err.field === undefined ? { error: err.message } : { error: err.message, field: err.field });
    return;
  }
  const db = dbError(err);
  if (db) {
    const answer = dbMessage(db);
    res.status(dbStatus(db.code)!).json(answer.field === undefined ? { error: answer.message } : { error: answer.message, field: answer.field });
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

/**
 * What the caller is told about an error they caused: an HttpError's status, message and field, or a database error
 * they can cause (see errorHandler); undefined for anything else (a bug, which stays a 500). A CSV import uses it to say
 * which line broke a rule.
 */
export function clientError(err: unknown): { status: number; message: string; field?: string } | undefined {
  if (err instanceof HttpError) return err.field === undefined ? { status: err.status, message: err.message } : { status: err.status, message: err.message, field: err.field };
  const db = dbError(err);
  if (!db) return undefined;
  const answer = dbMessage(db);
  return { status: dbStatus(db.code)!, message: answer.message, ...(answer.field === undefined ? {} : { field: answer.field }) };
}
