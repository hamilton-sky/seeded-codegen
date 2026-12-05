import { z } from "zod";

export const licenceSeatCreate = z.object({
  licenceId: z.string({ error: "is required" }).min(1, { message: "is required" }),
  personId: z.string({ error: "is required" }).min(1, { message: "is required" }),
});

export type LicenceSeatInput = z.infer<typeof licenceSeatCreate>;

export type LicenceSeat = {
  id: string;
  licenceId: string;
  personId: string;
};
