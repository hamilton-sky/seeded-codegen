import { z } from "zod";

export const reviewerInput = z.object({
  userName: z.string().trim().min(1, "User name is required").max(100, "User name must be at most 100 characters"),
  fullName: z.string().trim().min(1, "Full name is required").max(200, "Full name must be at most 200 characters"),
  organisationId: z.string().min(1, "Organisation is required"),
});
