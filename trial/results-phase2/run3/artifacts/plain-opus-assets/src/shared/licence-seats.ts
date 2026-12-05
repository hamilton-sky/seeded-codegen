import { z } from "zod";

export const licenceSeatCreateSchema = z.object({
  licenceId: z.string({ error: "is required" }).min(1, "is required"),
  personId: z.string({ error: "is required" }).min(1, "is required"),
});

export type LicenceSeat = {
  id: string;
  licenceId: string;
  personId: string;
};
