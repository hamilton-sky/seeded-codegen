import type { z } from "zod";

/** One readable message for a failed zod parse. */
export function issuesMessage(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const field = issue.path.join(".");
      if (issue.code === "unrecognized_keys") return issue.message;
      return field && !issue.message.toLowerCase().startsWith(labelOf(field).toLowerCase())
        ? `${field}: ${issue.message}`
        : issue.message;
    })
    .join("; ");
}

/** Per-field messages (first one per field) for a form. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "");
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

/** A JSON field name as a label: fullName -> Full name. */
export function labelOf(name: string): string {
  const spaced = name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
