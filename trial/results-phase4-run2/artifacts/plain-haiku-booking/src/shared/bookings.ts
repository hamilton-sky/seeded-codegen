import { z } from "zod";

export type Booking = {
  id: string;
  roomId: string;
  start: string;
  end: string;
  status: "active" | "cancelled";
};

// True when a YYYY-MM-DD string is a real calendar date (rejects 2031-02-30).
export function isRealDate(value: string): boolean {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const dateField = (label: string) =>
  z
    .string(`${label} is required`)
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${label} must be a date written YYYY-MM-DD`)
    .refine(isRealDate, `${label} must be a real calendar date`);

// Only roomId, start and end are read; a status sent by the client is dropped.
export const bookingInput = z
  .object({
    roomId: z.string("room is required").min(1, "room is required"),
    start: dateField("start"),
    end: dateField("end"),
  })
  .refine((b) => b.start < b.end, {
    message: "end must be after start",
    path: ["end"],
  });

export type BookingInput = z.infer<typeof bookingInput>;
