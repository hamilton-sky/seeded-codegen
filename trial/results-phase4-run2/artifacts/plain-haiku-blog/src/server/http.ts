import type { ZodError } from "zod";

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function notFound(): HttpError {
  return new HttpError(404, "not found");
}

export function badRequest(detail: string): HttpError {
  return new HttpError(400, `bad request: ${detail}`);
}

export function conflict(detail: string): HttpError {
  return new HttpError(409, `conflict: ${detail}`);
}

export function zodDetail(error: ZodError): string {
  return error.issues
    .map((issue) => (issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message))
    .join("; ");
}

// PostgreSQL error 23503: a foreign key still refers to the row.
export function isForeignKeyViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === "23503";
}
