import { z } from "zod";

const sku = z
  .string({ error: "Sku is required" })
  .trim()
  .min(1, "Sku is required");
const name = z
  .string({ error: "Name is required" })
  .trim()
  .min(1, "Name is required");
const quantity = z
  .number({ error: "Quantity must be a whole number" })
  .int("Quantity must be a whole number")
  .min(0, "Quantity must be 0 or more");

export const itemCreateSchema = z.object({
  sku,
  name,
  quantity: quantity.optional(),
});

export const itemUpdateSchema = z.object({
  sku: z.string().optional(),
  name: name.optional(),
  quantity: quantity.optional(),
});

export const itemAdjustSchema = z.object({
  delta: z
    .number({ error: "Delta must be a whole number" })
    .int("Delta must be a whole number"),
});

export type ItemCreate = z.infer<typeof itemCreateSchema>;
export type ItemUpdate = z.infer<typeof itemUpdateSchema>;

export type Item = {
  id: string;
  sku: string;
  name: string;
  quantity: number;
  archived: boolean;
};

/** One readable message for a failed zod check. */
export function issueMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid input";
  return issue.message;
}
