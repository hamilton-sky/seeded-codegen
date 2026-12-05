import { z } from "zod";

export const roomInput = z.object({
  name: z
    .string({ message: "Name is required" })
    .min(1, { message: "Name is required" })
    .max(100, { message: "Name is at most 100 characters" }),
  capacity: z
    .number({ message: "Capacity must be a whole number" })
    .int({ message: "Capacity must be a whole number" })
    .min(10, { message: "Capacity must be between 10 and 2000" })
    .max(2000, { message: "Capacity must be between 10 and 2000" }),
});

export type RoomInput = z.infer<typeof roomInput>;
