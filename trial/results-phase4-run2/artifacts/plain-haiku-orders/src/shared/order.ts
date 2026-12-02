import { z } from "zod";

// status and total are not accepted from the client: zod strips them, the server sets them.
export const orderCreateSchema = z.object({
  customer: z.string().trim().min(1),
});

export type OrderCreate = z.output<typeof orderCreateSchema>;
