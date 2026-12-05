import type { z } from "zod";

/** One readable message from a zod error: the first issue, prefixed with its field when it has one. */
export function zodMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid input";
  const path = issue.path.join(".");
  if (!path) return issue.message;
  return issue.message.toLowerCase().startsWith("invalid") ? `${path}: ${issue.message}` : issue.message;
}

/** Field name -> first message, for forms. */
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "");
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}
