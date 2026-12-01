import type { ErrorRequestHandler } from "express";
import type { z } from "zod";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function zodMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Bad request";
  const path = issue.path.join(".");
  return path && !issue.message.toLowerCase().startsWith(path.toLowerCase())
    ? `${path}: ${issue.message}`
    : issue.message;
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = err as { status?: number; type?: string; message?: string };
  if (e && typeof e.status === "number" && e.status >= 400 && e.status < 500) {
    const message = e.type === "entity.parse.failed" ? "Request body is not valid JSON" : e.message || "Bad request";
    res.status(e.status).json({ error: message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
};
