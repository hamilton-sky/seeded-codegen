import { z } from "zod";

export type FieldErrors = Record<string, string>;

/** One message per field, the first zod reported. Issues not tied to a field go under `_`. */
export function fieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? String(issue.path[0]) : "_";
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}

/** A required text field with readable messages. */
export function requiredText(label: string) {
  return z.string({
    error: (iss) => (iss.input === undefined || iss.input === null ? `${label} is required` : `${label} must be text`),
  });
}

/** A number field with readable messages. */
export function numberField(label: string) {
  return z.number({
    error: (iss) =>
      iss.input === undefined || iss.input === null || iss.input === ""
        ? `${label} is required`
        : `${label} must be a number`,
  });
}
