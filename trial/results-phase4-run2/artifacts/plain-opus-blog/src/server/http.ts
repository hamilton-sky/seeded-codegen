import type { ZodType } from "zod";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const notFound = (what: string) => new HttpError(404, `${what} not found`);

/** Parses a request body with a zod schema, throwing a 400 with the first issue's message. */
export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue?.path.join(".");
    const message = issue ? issue.message : "Invalid input";
    throw new HttpError(400, path && !message.toLowerCase().includes(path.toLowerCase()) ? `${path}: ${message}` : message);
  }
  return result.data;
}
