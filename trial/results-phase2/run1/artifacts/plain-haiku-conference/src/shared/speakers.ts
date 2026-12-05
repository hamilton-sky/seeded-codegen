import { z } from "zod";

export const speakerShape = {
  fullName: z
    .string({ error: "Full name is required" })
    .min(2, "Full name must be 2 to 100 characters")
    .max(100, "Full name must be 2 to 100 characters"),
  email: z.email({ error: "Enter a valid email address" }),
  bio: z.string({ error: "Bio must be text" }).max(3000, "Bio must be at most 3000 characters").nullish(),
  website: z
    .string({ error: "Website must be text" })
    .max(2000, "Website must be at most 2000 characters")
    .regex(/^https?:\/\/\S+$/i, "Website must start with http:// or https://")
    .nullish(),
};

export const speakerCreate = z.object(speakerShape);
export const speakerPatch = z.object(speakerShape).partial();

export type SpeakerInput = z.infer<typeof speakerCreate>;
