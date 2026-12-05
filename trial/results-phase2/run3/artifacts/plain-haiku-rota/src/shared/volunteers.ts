import { z } from "zod";

export const volunteerInput = z.object({
  fullName: z.string().min(2).max(100),
  phone: z.string().min(1).max(40),
  email: z.email().nullish(),
  userName: z.string().min(1).max(50),
});
