import { z } from "zod";
import { isoDateTime } from "./common.ts";

export const SHIFT_STATUSES = ["open", "cancelled"] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];

export const shiftFields = z.object({
  title: z.string().min(3).max(80),
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  cap: z.number().int().min(1).max(50),
});

export const shiftCreate = shiftFields;
export const shiftPatch = shiftFields.partial();

export type Shift = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  cap: number;
  filled: number;
  spotsLeft: number;
  status: ShiftStatus;
};
