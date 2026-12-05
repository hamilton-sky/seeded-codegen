import { z } from "zod";

export const seatInput = z.object({
  licenceId: z.string().min(1, "is required"),
  personId: z.string().min(1, "is required"),
});
