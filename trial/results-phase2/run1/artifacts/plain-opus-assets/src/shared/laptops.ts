import { z } from "zod";
import { boundedText, isoDate, today } from "./common.ts";

export const laptopStatuses = ["in-stock", "assigned", "repair", "retired"] as const;
export type LaptopStatus = (typeof laptopStatuses)[number];

export const laptopMoves = ["repair", "repaired", "retire"] as const;
export type LaptopMove = (typeof laptopMoves)[number];

const laptopFields = z.object({
  serial: z
    .string({ error: "Serial is required" })
    .trim()
    .regex(/^[A-Za-z0-9]{4,30}$/, "Serial must be 4 to 30 letters and digits"),
  model: boundedText("Model", 2, 80),
  purchasedOn: isoDate("Purchased on").refine((d) => d <= today(), "Purchased on can't be in the future"),
  warrantyEnds: isoDate("Warranty ends"),
  assignedToId: z
    .string({ error: "Person must be a person's id" })
    .trim()
    .min(1, "Person must be a person's id")
    .nullable()
    .optional(),
});

/** A whole laptop: the fields, and the warranty after the purchase. */
export const laptopCreate = laptopFields.superRefine((v, ctx) => {
  if (v.warrantyEnds <= v.purchasedOn) {
    ctx.addIssue({
      code: "custom",
      path: ["warrantyEnds"],
      message: "Warranty ends must be after the purchase",
    });
  }
});

export const laptopUpdate = laptopFields.partial();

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

export type LaptopPage = { items: Laptop[]; total: number };
