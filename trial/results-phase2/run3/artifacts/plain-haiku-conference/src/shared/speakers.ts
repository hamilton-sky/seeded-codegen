import { z } from "zod";

export const speakerInput = z.object({
  fullName: z
    .string({ message: "Full name is required" })
    .min(2, { message: "Full name must be 2 to 100 characters" })
    .max(100, { message: "Full name must be 2 to 100 characters" }),
  email: z.email({ message: "Email must be a valid address" }),
  bio: z.string().max(3000, { message: "Bio is at most 3000 characters" }).nullish(),
  website: z
    .string()
    .regex(/^https?:\/\/\S+$/, { message: "Website must start with http:// or https://" })
    .nullish(),
});

export type SpeakerInput = z.infer<typeof speakerInput>;
