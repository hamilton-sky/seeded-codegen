import { z } from "zod";

/** True when `value` is a real calendar date written YYYY-MM-DD. */
export function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

function dateField(label: string) {
  return z
    .string({ error: `${label} is required` })
    .min(1, { error: `${label} is required` })
    .refine(isIsoDate, { error: `${label} must be a date written YYYY-MM-DD` });
}

export const bookingCreateSchema = z
  .object({
    roomId: z.string({ error: "Room is required" }).min(1, { error: "Room is required" }),
    start: dateField("Start"),
    end: dateField("End"),
  })
  .superRefine((value, ctx) => {
    if (isIsoDate(value.start) && isIsoDate(value.end) && value.end <= value.start) {
      ctx.addIssue({ code: "custom", path: ["end"], message: "End must be after start" });
    }
  });

export type BookingCreate = z.infer<typeof bookingCreateSchema>;

export const bookingStatuses = ["active", "cancelled"] as const;
export type BookingStatus = (typeof bookingStatuses)[number];

export type Booking = {
  id: string;
  roomId: string;
  start: string;
  end: string;
  status: BookingStatus;
};

/** Two stretches overlap when one starts before the other ends. */
export function overlaps(a: { start: string; end: string }, b: { start: string; end: string }) {
  return a.start < b.end && b.start < a.end;
}
