import { z } from "zod";

export const roomFields = {
  name: z
    .string({ error: "is required" })
    .trim()
    .min(1, "is required")
    .max(100, "must be at most 100 characters"),
  capacity: z
    .number({ error: "must be a whole number" })
    .int("must be a whole number")
    .min(10, "must be at least 10")
    .max(2000, "must be at most 2000"),
};

export const roomCreateSchema = z.object(roomFields);
export const roomUpdateSchema = z.object(roomFields).partial();

export type RoomInput = z.infer<typeof roomCreateSchema>;

export interface Room {
  id: string;
  name: string;
  capacity: number;
}
