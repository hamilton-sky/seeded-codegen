import type { Response } from "express";
import type { ZodError } from "zod";

export function sendNotFound(res: Response): void {
  res.status(404).json({ error: "not found" });
}

export function sendBadRequest(res: Response, detail: string): void {
  res.status(400).json({ error: `bad request: ${detail}` });
}

// The first problem zod found, as "field: message".
export function zodDetail(error: ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "invalid body";
  const field = issue.path.map(String).join(".");
  return field ? `${field}: ${issue.message}` : issue.message;
}
