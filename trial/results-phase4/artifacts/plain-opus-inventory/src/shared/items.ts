import { z } from "zod";

const INT_MAX = 2147483647;

const requiredText = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, { error: `${label} is required` });

const quantity = z
  .number({ error: "Quantity must be a whole number" })
  .int({ error: "Quantity must be a whole number" })
  .min(0, { error: "Quantity must be 0 or more" })
  .max(INT_MAX, { error: "Quantity is too large" });

export const itemCreateSchema = z.object({
  sku: requiredText("Sku"),
  name: requiredText("Name"),
  quantity: quantity.optional(),
});

/** A change: name and quantity only. The SKU is fixed once created. */
export const itemUpdateSchema = z.object({
  name: requiredText("Name").optional(),
  quantity: quantity.optional(),
});

export const itemAdjustSchema = z.object({
  amount: z
    .number({ error: "Amount must be a whole number" })
    .int({ error: "Amount must be a whole number" })
    .min(-INT_MAX, { error: "Amount is too large" })
    .max(INT_MAX, { error: "Amount is too large" }),
});

export type ItemCreate = z.infer<typeof itemCreateSchema>;
export type ItemUpdate = z.infer<typeof itemUpdateSchema>;
export type ItemAdjust = z.infer<typeof itemAdjustSchema>;

export type Item = {
  id: string;
  sku: string;
  name: string;
  quantity: number;
  archived: boolean;
};

/** Turns a typed number into a number when it looks like one, otherwise keeps the text for the check to report. */
export function parseNumberInput(value: string): unknown {
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  if (/^[+-]?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return trimmed;
}

/** The first message of a zod error, prefixed by nothing: messages already name their field. */
export function firstIssueMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid input";
}
