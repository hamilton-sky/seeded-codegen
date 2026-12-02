import type { ZodError, ZodType } from "zod";

// An error that the app answers with a JSON body of { error } and this status.
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function notFound(what: string): HttpError {
  return new HttpError(404, `${what} not found`);
}

export function badRequest(message: string): HttpError {
  return new HttpError(400, `bad request: ${message}`);
}

export function conflict(message: string): HttpError {
  return new HttpError(409, `conflict: ${message}`);
}

function describe(error: ZodError): string {
  return error.issues
    .map((issue) => (issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message))
    .join("; ");
}

// Checks a request body with a zod schema; anything that does not fit is a 400.
export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw badRequest(describe(result.error));
  return result.data;
}
