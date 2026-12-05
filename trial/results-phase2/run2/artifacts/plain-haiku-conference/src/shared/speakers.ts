import { z } from "zod";

export const speakerFields = {
  fullName: z
    .string()
    .min(2, "fullName must be 2 to 100 characters")
    .max(100, "fullName must be 2 to 100 characters"),
  email: z.email("email must be an email address"),
  bio: z.string().max(3000, "bio must be at most 3000 characters").nullish(),
  website: z
    .union([
      z.url({ protocol: /^https?$/, message: "website must start with http:// or https://" }),
      z.literal(""),
    ])
    .nullish(),
};

export const speakerCreateSchema = z.object(speakerFields);
export const speakerUpdateSchema = z.object(speakerFields).partial();

export type SpeakerCreateInput = z.infer<typeof speakerCreateSchema>;
