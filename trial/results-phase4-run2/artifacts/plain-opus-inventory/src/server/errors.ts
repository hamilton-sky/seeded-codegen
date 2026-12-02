export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const notFound = (message = "Not found") => new HttpError(404, message);
export const badRequest = (message = "Bad request") => new HttpError(400, message);
export const conflict = (message = "Conflict") => new HttpError(409, message);

/** True when a database error (or its cause) is a unique violation. */
export function isUniqueViolation(err: unknown): boolean {
  let current: unknown = err;
  for (let i = 0; i < 5 && current; i++) {
    if (typeof current === "object" && current !== null && (current as { code?: unknown }).code === "23505") {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
