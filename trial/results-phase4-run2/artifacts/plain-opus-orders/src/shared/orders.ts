import { z } from "zod";

export const orderStatuses = ["draft", "placed", "cancelled"] as const;
export type OrderStatus = (typeof orderStatuses)[number];

/** `status` and `total` are not accepted from the client: unknown keys are dropped. */
export const orderCreateSchema = z.object({
  customer: z
    .string({ error: "Customer is required" })
    .trim()
    .min(1, { error: "Customer is required" }),
});

export type OrderCreate = z.infer<typeof orderCreateSchema>;

export type Order = {
  id: string;
  customer: string;
  status: OrderStatus;
  total: number;
};
