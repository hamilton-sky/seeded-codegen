import { z } from "zod";

export const roomCreateSchema = z.object({
  name: z
    .string({ error: "Name is required" })
    .trim()
    .min(1, "Name is required")
    .max(100, "Name must be at most 100 characters"),
  capacity: z
    .number({ error: "Capacity must be a whole number" })
    .int("Capacity must be a whole number")
    .min(10, "Capacity must be at least 10")
    .max(2000, "Capacity must be at most 2000"),
});

export const roomPatchSchema = roomCreateSchema.partial();

export type RoomInput = z.infer<typeof roomCreateSchema>;

export type Room = { id: string; name: string; capacity: number };
