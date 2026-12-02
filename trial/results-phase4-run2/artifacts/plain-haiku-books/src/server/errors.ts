import type { ZodError } from "zod";

// An error with the HTTP status it should be answered with.
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function badRequestFrom(err: ZodError): HttpError {
  const issue = err.issues[0];
  const where = issue && issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
  return new HttpError(400, `bad request: ${where}${issue?.message ?? "invalid input"}`);
}

// PostgreSQL reports a unique violation as SQLSTATE 23505; drizzle may wrap it in `cause`.
export function isUniqueViolation(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 3 && typeof current === "object" && current !== null; depth++) {
    if ((current as { code?: unknown }).code === "23505") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
