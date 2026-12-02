import { z } from "zod";

export const roomInput = z.object({
  name: z.string("name is required").trim().min(1, "name is required"),
});

export type RoomInput = z.infer<typeof roomInput>;

export type Room = { id: string; name: string };
