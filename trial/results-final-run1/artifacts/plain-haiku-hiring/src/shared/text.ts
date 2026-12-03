import { z } from "zod";

// An optional text value: missing, null and "" all become null.
export function optionalText() {
  return z
    .string()
    .trim()
    .nullish()
    .transform((value) => (value ? value : null));
}
