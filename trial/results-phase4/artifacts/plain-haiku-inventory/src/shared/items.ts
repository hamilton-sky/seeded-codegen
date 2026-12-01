import { z } from "zod";

// Largest value a PostgreSQL integer column holds.
export const MAX_QUANTITY = 2147483647;

export interface ItemView {
  id: string;
  sku: string;
  name: string;
  quantity: number;
  archived: boolean;
}

const skuField = z.string({ error: "sku is required" }).trim().min(1, "sku is required");
const nameField = z.string({ error: "name is required" }).trim().min(1, "name is required");
const quantityField = z
  .number({ error: "quantity must be a whole number" })
  .int("quantity must be a whole number")
  .min(0, "quantity must be 0 or more")
  .max(MAX_QUANTITY, "quantity is too large");

export const createItemSchema = z.object({
  sku: skuField,
  name: nameField,
  quantity: quantityField.optional(),
});

// Strict: any key other than name and quantity (such as sku) is refused.
export const updateItemSchema = z.strictObject({
  name: nameField.optional(),
  quantity: quantityField.optional(),
});

export const adjustItemSchema = z.object({
  amount: z
    .number({ error: "amount must be a whole number" })
    .int("amount must be a whole number")
    .min(-MAX_QUANTITY, "amount is too large")
    .max(MAX_QUANTITY, "amount is too large"),
});
