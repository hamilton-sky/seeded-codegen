import { z } from "zod";
import { optionalText } from "./common.ts";

const website = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : typeof v === "string" ? v.trim() : v),
  z
    .string()
    .max(2000, "must be at most 2000 characters")
    .regex(/^https?:\/\/[^\s]+$/i, "must be a web address starting with http:// or https://")
    .refine((v) => URL.canParse(v), "must be a valid web address")
    .nullable()
    .optional(),
);

export const speakerFields = {
  fullName: z
    .string({ error: "is required" })
    .trim()
    .min(2, "must be at least 2 characters")
    .max(100, "must be at most 100 characters"),
  email: z.string({ error: "is required" }).trim().pipe(z.email("must be a valid email address")),
  bio: optionalText(3000),
  website,
};

export const speakerCreateSchema = z.object(speakerFields);
export const speakerUpdateSchema = z.object(speakerFields).partial();

export type SpeakerInput = z.infer<typeof speakerCreateSchema>;

export interface Speaker {
  id: string;
  fullName: string;
  email: string;
  bio: string | null;
  website: string | null;
  sessionCount: number;
}
