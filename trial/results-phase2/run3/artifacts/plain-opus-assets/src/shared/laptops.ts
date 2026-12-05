import { z } from "zod";
import { dateString, today } from "./common.ts";

export const laptopStatuses = ["in-stock", "assigned", "repair", "retired"] as const;
export type LaptopStatus = (typeof laptopStatuses)[number];

export const MAX_LAPTOPS_PER_PERSON = 2;

const serial = z
  .string({ error: "is required" })
  .regex(/^[A-Za-z0-9]{4,30}$/, "must be 4 to 30 letters and digits");
const model = z
  .string({ error: "is required" })
  .trim()
  .min(2, "must be 2 to 80 characters")
  .max(80, "must be 2 to 80 characters");
const purchasedOn = dateString.refine((v) => v <= today(), { message: "can't be in the future" });
const warrantyEnds = dateString;
const assignedToId = z.string({ error: "must be a person's id or null" }).min(1, "must be a person's id").nullable();

export const warrantyMessage = "must be after the purchase date";

export const laptopCreateSchema = z
  .object({
    serial,
    model,
    purchasedOn,
    warrantyEnds,
    assignedToId: assignedToId.optional(),
  })
  .refine((v) => v.warrantyEnds > v.purchasedOn, { message: warrantyMessage, path: ["warrantyEnds"] });

export const laptopUpdateSchema = z.object({
  serial: serial.optional(),
  model: model.optional(),
  purchasedOn: purchasedOn.optional(),
  warrantyEnds: warrantyEnds.optional(),
  assignedToId: assignedToId.optional(),
});

export const laptopMoves = ["repair", "repaired", "retire"] as const;
export type LaptopMove = (typeof laptopMoves)[number];

export const laptopQuerySchema = z.object({
  q: z.string().optional(),
  status: z.enum(laptopStatuses, { error: `status must be one of ${laptopStatuses.join(", ")}` }).optional(),
  assignedToId: z.string().optional(),
  "warrantyEnds.gte": dateString.optional(),
  "warrantyEnds.lt": dateString.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export type Laptop = {
  id: string;
  serial: string;
  model: string;
  purchasedOn: string;
  warrantyEnds: string;
  assignedToId: string | null;
  status: LaptopStatus;
};

export type Page<T> = { items: T[]; total: number };
