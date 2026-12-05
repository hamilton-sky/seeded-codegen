import { z } from "zod";

export const locationInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(120, "Name is at most 120 characters"),
  floor: z
    .number({ error: "Floor must be a whole number" })
    .int("Floor must be a whole number")
    .min(-3, "Floor must be from -3 up")
    .max(40, "Floor must be up to 40"),
});

export const locationPatch = locationInput.partial();

export type LocationInput = z.infer<typeof locationInput>;
