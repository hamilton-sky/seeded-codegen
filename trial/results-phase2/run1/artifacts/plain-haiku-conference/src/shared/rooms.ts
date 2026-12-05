import { z } from "zod";

export const roomShape = {
  name: z
    .string({ error: "Name is required" })
    .min(1, "Name is required")
    .max(100, "Name must be at most 100 characters"),
  capacity: z
    .number({ error: "Capacity must be a whole number" })
    .int("Capacity must be a whole number")
    .min(10, "Capacity must be 10 to 2000")
    .max(2000, "Capacity must be 10 to 2000"),
};

export const roomCreate = z.object(roomShape);
export const roomPatch = z.object(roomShape).partial();

export type RoomInput = z.infer<typeof roomCreate>;
