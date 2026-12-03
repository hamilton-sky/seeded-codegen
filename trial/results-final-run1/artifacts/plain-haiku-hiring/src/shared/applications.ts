import { z } from "zod";
import { optionalText } from "./text.ts";

// openingId and candidateId are fixed once an application exists, so only coverNote can change.
export const applicationCreate = z.object({
  openingId: z.string().min(1, "Opening is required"),
  candidateId: z.string().min(1, "Candidate is required"),
  coverNote: optionalText(),
});

export const applicationUpdate = z.object({ coverNote: optionalText() }).partial();
