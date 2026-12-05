import { z } from "zod";

export const licenceSeatCreate = z.object({
  licenceId: z.string({ error: "Licence is required" }).trim().min(1, "Licence is required"),
  personId: z.string({ error: "Person is required" }).trim().min(1, "Person is required"),
});

export type LicenceSeatInput = z.infer<typeof licenceSeatCreate>;

export type LicenceSeat = LicenceSeatInput & { id: string };
