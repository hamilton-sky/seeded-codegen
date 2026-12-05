import { z } from "zod";

export const FLOOR_MIN = -3;
export const FLOOR_MAX = 40;

const floorMessage = `Floor must be a whole number from ${FLOOR_MIN} to ${FLOOR_MAX}`;

const fields = {
  name: z
    .string({ error: "Name is required" })
    .trim()
    .min(1, "Name is required")
    .max(120, "Name must be at most 120 characters"),
  floor: z
    .number({ error: floorMessage })
    .int(floorMessage)
    .min(FLOOR_MIN, floorMessage)
    .max(FLOOR_MAX, floorMessage),
};

export const locationCreateSchema = z.object(fields, { error: "The body must be a JSON object" });
export const locationUpdateSchema = z
  .object(fields, { error: "The body must be a JSON object" })
  .partial();

export type LocationCreate = z.infer<typeof locationCreateSchema>;
export type LocationUpdate = z.infer<typeof locationUpdateSchema>;

export type Location = {
  id: string;
  name: string;
  floor: number;
  openCount: number;
};
