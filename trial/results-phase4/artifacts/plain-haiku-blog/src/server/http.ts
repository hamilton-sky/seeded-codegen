import type { Response } from "express";
import type { ZodError } from "zod";

export function sendError(res: Response, status: number, message: string): void {
  res.status(status).json({ error: message });
}

export function badRequest(res: Response, error: ZodError | string): void {
  const detail =
    typeof error === "string"
      ? error
      : error.issues.map((issue) => issue.message).join("; ");
  sendError(res, 400, `bad request: ${detail}`);
}

// Reads ?published=true|false. Returns undefined when absent, "invalid" when malformed.
export function parsePublished(raw: unknown): boolean | undefined | "invalid" {
  if (raw === undefined) return undefined;
  if (raw === "true") return true;
  if (raw === "false") return false;
  return "invalid";
}
