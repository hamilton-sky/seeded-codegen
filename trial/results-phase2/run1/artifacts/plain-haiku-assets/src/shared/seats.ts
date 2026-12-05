import { z } from "zod";

export const seatCreate = z.object({
  licenceId: z.string().min(1, "licenceId is required"),
  personId: z.string().min(1, "personId is required"),
});

export const seatFilter = z.object({
  licenceId: z.string().min(1).optional(),
  personId: z.string().min(1).optional(),
});
