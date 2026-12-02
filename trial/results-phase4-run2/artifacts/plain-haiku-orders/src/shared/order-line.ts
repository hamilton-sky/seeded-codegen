import { z } from "zod";

export const orderLineCreateSchema = z.object({
  orderId: z.string().min(1),
  productId: z.string().min(1),
  quantity: z.number().int().min(1),
});

export type OrderLineCreate = z.output<typeof orderLineCreateSchema>;
