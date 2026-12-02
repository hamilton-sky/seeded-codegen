import { z } from "zod";

// The shape the API returns for an item.
export type Item = {
  id: string;
  sku: string;
  name: string;
  quantity: number;
  archived: boolean;
};

const MAX_INT = 2147483647;

const quantity = z
  .number({ error: "quantity must be a whole number" })
  .int({ error: "quantity must be a whole number" })
  .min(0, { error: "quantity must be 0 or more" })
  .max(MAX_INT, { error: "quantity is too large" });

// POST /items
export const createItemSchema = z.object({
  sku: z.string({ error: "sku is required" }).trim().min(1, { error: "sku is required" }),
  name: z.string({ error: "name is required" }).trim().min(1, { error: "name is required" }),
  quantity: quantity.optional(),
});

// PATCH /items/<id>: the sku can never change, so sending one is refused.
export const updateItemSchema = z.object({
  sku: z.undefined({ error: "sku cannot be changed" }).optional(),
  name: z.string({ error: "name is required" }).trim().min(1, { error: "name is required" }).optional(),
  quantity: quantity.optional(),
});

// POST /items/<id>/adjust
export const adjustItemSchema = z.object({
  delta: z
    .number({ error: "delta must be a whole number" })
    .int({ error: "delta must be a whole number" })
    .min(-MAX_INT, { error: "delta is too large" })
    .max(MAX_INT, { error: "delta is too large" }),
});
