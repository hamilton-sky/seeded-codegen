import { z } from "zod";

export const FLOOR_MIN = -3;
export const FLOOR_MAX = 40;

const name = z
  .string({ error: "Name is required" })
  .trim()
  .min(1, { error: "Name is required" })
  .max(200, { error: "Name must be at most 200 characters" });

const floor = z
  .number({ error: "Floor must be a whole number" })
  .int({ error: "Floor must be a whole number" })
  .min(FLOOR_MIN, { error: `Floor must be at least ${FLOOR_MIN}` })
  .max(FLOOR_MAX, { error: `Floor must be at most ${FLOOR_MAX}` });

export const locationCreateSchema = z.object({ name, floor });
export const locationUpdateSchema = z.object({ name: name.optional(), floor: floor.optional() });

export type LocationCreate = z.infer<typeof locationCreateSchema>;
export type LocationUpdate = z.infer<typeof locationUpdateSchema>;

export interface Location {
  id: string;
  name: string;
  floor: number;
  openCount: number;
}
