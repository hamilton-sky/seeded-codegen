import type { ErrorRequestHandler, Request, RequestHandler } from "express";
import type { z } from "zod";
import { fieldErrors } from "../shared/common.ts";

export class HttpError extends Error {
  status: number;
  fields?: Record<string, string>;
  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export const badRequest = (message: string, fields: Record<string, string> = {}) => new HttpError(400, message, fields);
export const notFound = (message: string) => new HttpError(404, message);
export const conflict = (message: string) => new HttpError(409, message);

/** Validates a JSON body against a zod schema, or throws a 400 naming each bad field. */
export function parseBody<S extends z.ZodType>(schema: S, req: Request): z.output<S> {
  const body: unknown = req.body;
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("The request body must be a JSON object", { body: "Expected a JSON object" });
  }
  return parseWith(schema, body);
}

export function parseWith<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = fieldErrors(result.error);
    const summary = Object.entries(fields)
      .map(([field, message]) => `${field}: ${message}`)
      .join("; ");
    throw badRequest(`Invalid input: ${summary}`, fields);
  }
  return result.data;
}

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    const body: { error: string; fields?: Record<string, string> } = { error: err.message };
    if (err.status === 400) body.fields = err.fields ?? {};
    res.status(err.status).json(body);
    return;
  }
  const status = typeof err?.status === "number" ? err.status : typeof err?.statusCode === "number" ? err.statusCode : 500;
  if (status >= 400 && status < 500) {
    const body: { error: string; fields?: Record<string, string> } = {
      error: status === 400 && err?.type === "entity.parse.failed" ? "The request body is not valid JSON" : String(err?.message ?? "Bad request"),
    };
    if (status === 400) body.fields = { body: body.error };
    res.status(status).json(body);
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server" });
};
