// The app's HTTP error handling: every error leaves as JSON `{"error": "<message>"}`. Copied as is into every
// generated app (src/server/http.ts). This is the first code a hostile request meets: no stack trace, SQL or
// driver message ever goes into a response body.
import type { ErrorRequestHandler, RequestHandler } from "express";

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

/**
 * Mounted last. HttpError -> its status and message; a body that is not JSON -> 400; a body that cannot be
 * read through the caller's fault -> its 4xx status; anything else -> logged and 500.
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
  if (isJsonParseError(err)) {
    res.status(400).json({ error: "the body is not valid JSON" });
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
