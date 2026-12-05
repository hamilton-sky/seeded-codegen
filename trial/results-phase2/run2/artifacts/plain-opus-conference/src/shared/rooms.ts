import { z } from "zod";

export const roomName = z
  .string({ error: "Name is required" })
  .trim()
  .min(1, "Name is required")
  .max(100, "Name must be at most 100 characters");

export const roomCapacity = z
  .number({ error: "Capacity must be a whole number" })
  .int("Capacity must be a whole number")
  .min(10, "Capacity must be between 10 and 2000")
  .max(2000, "Capacity must be between 10 and 2000");

export const roomCreateSchema = z.object({
  name: roomName,
  capacity: roomCapacity,
});

export const roomPatchSchema = z.object({
  name: roomName.optional(),
  capacity: roomCapacity.optional(),
});

export type RoomInput = z.infer<typeof roomCreateSchema>;

export interface Room {
  id: string;
  name: string;
  capacity: number;
}
