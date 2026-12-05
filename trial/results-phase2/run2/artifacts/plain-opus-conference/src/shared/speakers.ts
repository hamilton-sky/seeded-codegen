import { z } from "zod";
import { blankToNull } from "./common.ts";

export const speakerFullName = z
  .string({ error: "Full name is required" })
  .trim()
  .min(2, "Full name must be 2 to 100 characters")
  .max(100, "Full name must be 2 to 100 characters");

export const speakerEmail = z
  .string({ error: "Email is required" })
  .trim()
  .pipe(z.email("Email must be a valid email address").max(254, "Email is too long"));

export const speakerBio = z.preprocess(
  blankToNull,
  z.string({ error: "Bio must be text" }).max(3000, "Bio must be at most 3000 characters").nullable(),
);

export const speakerWebsite = z.preprocess(
  (v) => (typeof v === "string" ? (blankToNull(v.trim()) as unknown) : v),
  z
    .string({ error: "Website must be text" })
    .max(2000, "Website is too long")
    .refine((value) => {
      if (!/^https?:\/\//i.test(value)) return false;
      try {
        const url = new URL(value);
        return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.length > 0;
      } catch {
        return false;
      }
    }, "Website must be a web address starting with http:// or https://")
    .nullable(),
);

export const speakerCreateSchema = z.object({
  fullName: speakerFullName,
  email: speakerEmail,
  bio: speakerBio.optional(),
  website: speakerWebsite.optional(),
});

export const speakerPatchSchema = z.object({
  fullName: speakerFullName.optional(),
  email: speakerEmail.optional(),
  bio: speakerBio.optional(),
  website: speakerWebsite.optional(),
});

export type SpeakerInput = z.infer<typeof speakerCreateSchema>;

export interface Speaker {
  id: string;
  fullName: string;
  email: string;
  bio: string | null;
  website: string | null;
  sessionCount: number;
}
