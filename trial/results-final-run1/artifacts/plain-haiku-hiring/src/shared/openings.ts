import { z } from "zod";
import { departments } from "./enums.ts";

// status, applicationCount and hiredCount are set by the server, so they are not accepted here.
export const openingCreate = z.object({
  title: z.string().trim().min(1, "Title is required"),
  department: z.enum(departments),
  location: z.string().trim().min(1, "Location is required"),
  headcount: z.number().int().min(1, "Headcount must be at least 1"),
  closesOn: z
    .iso.date()
    .nullish()
    .transform((value) => value ?? null),
});

export const openingUpdate = openingCreate.partial();
