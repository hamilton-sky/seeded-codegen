import type { z } from "zod";

export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

export function notFound(): HttpError {
  return new HttpError(404, "not found");
}

// Checks a request body with a zod schema; a failure is a 400 with the first problem found.
export function parseBody<O>(schema: z.ZodType<O>, body: unknown): O {
  const result = schema.safeParse(body);
  if (result.success) {
    return result.data;
  }
  const issue = result.error.issues[0];
  throw new HttpError(400, `bad request: ${issue ? issue.message : "invalid body"}`);
}
