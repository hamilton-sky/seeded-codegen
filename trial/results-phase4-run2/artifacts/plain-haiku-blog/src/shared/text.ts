import { z } from "zod";

// A text value that must contain something other than whitespace. Values are kept as typed.
export function requiredText(message: string) {
  return z.string({ error: message }).refine((value) => value.trim().length > 0, { error: message });
}
