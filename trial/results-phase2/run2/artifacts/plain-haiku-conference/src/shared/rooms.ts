import { z } from "zod";

export const roomFields = {
  name: z.string().min(1, "name must not be empty").max(100, "name must be at most 100 characters"),
  capacity: z
    .number()
    .int("capacity must be a whole number")
    .min(10, "capacity must be from 10 to 2000")
    .max(2000, "capacity must be from 10 to 2000"),
};

export const roomCreateSchema = z.object(roomFields);
export const roomUpdateSchema = z.object(roomFields).partial();

export type RoomCreateInput = z.infer<typeof roomCreateSchema>;
