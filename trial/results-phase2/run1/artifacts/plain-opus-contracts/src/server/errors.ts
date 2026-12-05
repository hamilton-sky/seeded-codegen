import type { ErrorRequestHandler } from "express";
import type { z } from "zod";
import { fieldErrors, type FieldErrors } from "../shared/validation.ts";

export class HttpError extends Error {
  status: number;
  fields?: FieldErrors;
  constructor(status: number, message: string, fields?: FieldErrors) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export const notFound = (what: string) => new HttpError(404, `${what} not found`);
export const conflict = (message: string) => new HttpError(409, message);

/** A 400 naming each bad field. */
export function badFields(fields: FieldErrors): HttpError {
  const message = Object.entries(fields)
    .map(([field, msg]) => (field === "_" ? msg : `${field}: ${msg}`))
    .join("; ");
  return new HttpError(400, message || "Invalid input", fields);
}

/** Parses with a zod schema, throwing a 400 that names each bad field. */
export function parseOr400<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "The body must be a JSON object", { _: "The body must be a JSON object" });
  }
  const result = schema.safeParse(value);
  if (!result.success) throw badFields(fieldErrors(result.error));
  return result.data;
}

export function parseQueryOr400<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw badFields(fieldErrors(result.error));
  return result.data;
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json(err.fields ? { error: err.message, fields: err.fields } : { error: err.message });
    return;
  }
  const e = err as { type?: string; status?: number; message?: string };
  if (e?.type === "entity.parse.failed") {
    res.status(400).json({ error: "The body is not valid JSON", fields: { _: "The body is not valid JSON" } });
    return;
  }
  if (typeof e?.status === "number" && e.status >= 400 && e.status < 500) {
    res.status(e.status).json({ error: e.message ?? "Bad request" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
};
