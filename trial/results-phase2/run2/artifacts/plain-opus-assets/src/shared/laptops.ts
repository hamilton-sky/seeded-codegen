import { z } from "zod";
import { isoDate, text, todayIso } from "./common.ts";

export const laptopStatuses = ["in-stock", "assigned", "repair", "retired"] as const;
export type LaptopStatus = (typeof laptopStatuses)[number];

const fields = {
  serial: z
    .string({ error: "is required" })
    .regex(/^[A-Za-z0-9]{4,30}$/, { message: "must be 4 to 30 letters and digits" }),
  model: text(2, 80),
  purchasedOn: isoDate.refine((v) => v <= todayIso(), { message: "can't be in the future" }),
  warrantyEnds: isoDate,
  assignedToId: z.string({ error: "must be a person's id or null" }).min(1).nullable().optional(),
};

const warrantyAfterPurchase = (d: { purchasedOn: string; warrantyEnds: string }) =>
  d.warrantyEnds > d.purchasedOn;

export const laptopCreate = z
  .object(fields)
  .refine(warrantyAfterPurchase, {
    path: ["warrantyEnds"],
    message: "must be after the purchase date",
  });

export const laptopPatch = z.object(fields).partial();

export type LaptopInput = z.infer<typeof laptopCreate>;

export type Laptop = {
  id: string;
  serial: string;
  model: string;
  purchasedOn: string;
  warrantyEnds: string;
  assignedToId: string | null;
  status: LaptopStatus;
};

export const laptopMoves = ["repair", "repaired", "retire"] as const;
export type LaptopMove = (typeof laptopMoves)[number];
