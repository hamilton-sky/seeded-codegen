import { z } from "zod";

export const seatInput = z.object({
  licenceId: z.string().min(1),
  personId: z.string().min(1),
});
