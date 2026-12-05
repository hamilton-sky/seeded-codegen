import { z } from "zod";

export const volunteerFields = z.object({
  fullName: z.string().min(2).max(100),
  phone: z.string().min(3).max(30),
  email: z.email().max(200).nullish(),
  userName: z.string().min(2).max(50),
});

export const volunteerCreate = volunteerFields;
export const volunteerPatch = volunteerFields.partial();

export type VolunteerInput = z.infer<typeof volunteerCreate>;

export type ShiftRef = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: "open" | "cancelled";
};

export type Volunteer = {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  userName: string;
  shiftCount: number;
  shifts: ShiftRef[];
};
