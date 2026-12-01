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

export function badRequestFrom(error: ZodError): HttpError {
  const issue = error.issues[0];
  if (!issue) return badRequest("invalid body");
  const where = issue.path.length > 0 ? `${issue.path.map(String).join(".")}: ` : "";
  return badRequest(`${where}${issue.message}`);
}
