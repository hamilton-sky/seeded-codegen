import type { ErrorRequestHandler } from "express";
import type { z } from "zod";
import { fieldErrors } from "../shared/contracts.ts";

export class HttpError extends Error {
  status: number;
  fields?: Record<string, string>;
  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export const notFound = (what: string) => new HttpError(404, `${what} not found`);
export const conflict = (message: string) => new HttpError(409, message);
export const badField = (field: string, message: string) => new HttpError(400, message, { [field]: message });

/** Parses with a zod schema, or throws a 400 naming each bad field. */
export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  if (value === undefined || value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "The body must be a JSON object", { _: "The body must be a JSON object" });
  }
  const result = schema.safeParse(value);
  if (!result.success) {
    const fields = fieldErrors(result.error);
    const message = Object.entries(fields)
      .map(([k, m]) => (k === "_" ? m : `${k}: ${m}`))
      .join("; ");
    throw new HttpError(400, `Invalid input: ${message}`, fields);
  }
  return result.data;
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json(err.fields ? { error: err.message, fields: err.fields } : { error: err.message });
    return;
  }
  const status = typeof err?.status === "number" ? err.status : typeof err?.statusCode === "number" ? err.statusCode : 500;
  if (status >= 400 && status < 500) {
    const message = err?.type === "entity.parse.failed" ? "The body is not valid JSON" : String(err?.message ?? "Bad request");
    res.status(status).json(status === 400 ? { error: message, fields: { _: message } } : { error: message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server" });
};
