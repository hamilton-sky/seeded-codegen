import { z } from "zod";
import { FLOOR_MAX, FLOOR_MIN } from "./constants.ts";

export const locationName = z
  .string({ error: "Name is required" })
  .transform((s) => s.trim())
  .pipe(
    z
      .string()
      .min(1, { error: "Name is required" })
      .max(120, { error: "Name must be at most 120 characters" }),
  );

export const locationInput = z.object({
  name: locationName,
  floor: z
    .number({ error: "Floor must be a whole number" })
    .int({ error: "Floor must be a whole number" })
    .min(FLOOR_MIN, { error: `Floor must be from ${FLOOR_MIN} to ${FLOOR_MAX}` })
    .max(FLOOR_MAX, { error: `Floor must be from ${FLOOR_MIN} to ${FLOOR_MAX}` }),
});

export const locationPatch = locationInput.partial();
