import { z } from "zod";

export function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\/\S+$/i.test(value)) return false;
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

const website = z.union([
  z.literal(""),
  z
    .string()
    .max(2000, "Website must be at most 2000 characters")
    .refine(isHttpUrl, "Website must be a web address starting with http:// or https://"),
]);

export const speakerCreateSchema = z.object({
  fullName: z
    .string({ error: "Full name is required" })
    .trim()
    .min(2, "Full name must be at least 2 characters")
    .max(100, "Full name must be at most 100 characters"),
  email: z
    .email({ error: "Email must be a valid email address" })
    .max(254, "Email must be at most 254 characters"),
  bio: z.string().max(3000, "Bio must be at most 3000 characters").nullish(),
  website: website.nullish(),
});

export const speakerPatchSchema = speakerCreateSchema.partial();

export type SpeakerInput = z.infer<typeof speakerCreateSchema>;

export type Speaker = {
  id: string;
  fullName: string;
  email: string;
  bio: string | null;
  website: string | null;
  sessionCount: number;
};
