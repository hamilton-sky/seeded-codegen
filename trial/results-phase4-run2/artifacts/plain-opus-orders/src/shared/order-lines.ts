import { z } from "zod";

export const orderLineCreateSchema = z.object({
  orderId: z.string({ error: "Order is required" }).min(1, { error: "Order is required" }),
  productId: z.string({ error: "Product is required" }).min(1, { error: "Product is required" }),
  quantity: z
    .number({
      error: (issue) =>
        issue.input === undefined || issue.input === null
          ? "Quantity is required"
          : "Quantity must be a whole number",
    })
    .int({ error: "Quantity must be a whole number" })
    .min(1, { error: "Quantity must be 1 or more" }),
});

export type OrderLineCreate = z.infer<typeof orderLineCreateSchema>;

export type OrderLine = {
  id: string;
  orderId: string;
  productId: string;
  quantity: number;
};
