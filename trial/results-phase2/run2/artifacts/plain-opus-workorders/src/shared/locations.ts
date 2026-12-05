import { z } from "zod";

export const FLOOR_MIN = -3;
export const FLOOR_MAX = 40;

export const locationName = z
  .string({ error: "Name is required" })
  .trim()
  .min(1, "Name is required")
  .max(100, "Name must be at most 100 characters");

export const locationFloor = z
  .number({ error: "Floor must be a whole number" })
  .int("Floor must be a whole number")
  .min(FLOOR_MIN, `Floor must be at least ${FLOOR_MIN}`)
  .max(FLOOR_MAX, `Floor must be at most ${FLOOR_MAX}`);

export const locationCreateSchema = z.object({
  name: locationName,
  floor: locationFloor,
});

export const locationUpdateSchema = locationCreateSchema.partial();

export type LocationCreate = z.infer<typeof locationCreateSchema>;
export type LocationUpdate = z.infer<typeof locationUpdateSchema>;

export type Location = {
  id: string;
  name: string;
  floor: number;
  openCount: number;
};
