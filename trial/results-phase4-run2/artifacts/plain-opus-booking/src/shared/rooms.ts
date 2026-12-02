import { z } from "zod";

export const roomCreateSchema = z.object({
  name: z
    .string({ error: "Name is required" })
    .trim()
    .min(1, { error: "Name is required" }),
});

export type RoomCreate = z.infer<typeof roomCreateSchema>;

export type Room = {
  id: string;
  name: string;
};
