import { z } from "zod";
import { blankToNull, requiredText } from "./common.ts";

const websitePattern = /^https?:\/\/[^\s/?#]+\.[^\s]*$|^https?:\/\/localhost(:\d+)?(\/\S*)?$/i;

function isWebAddress(value: string): boolean {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.length > 0 && websitePattern.test(value);
  } catch {
    return false;
  }
}

const name = requiredText("Name").trim().min(1, "Name is required").max(200, "Name must be at most 200 characters");
const website = z.preprocess(
  blankToNull,
  requiredText("Website")
    .trim()
    .max(2000, "Website must be at most 2000 characters")
    .refine(isWebAddress, "Website must be a web address starting with http:// or https://")
    .nullish(),
);
const phone = z.preprocess(
  blankToNull,
  requiredText("Phone").trim().max(50, "Phone must be at most 50 characters").nullish(),
);

export const supplierCreateSchema = z.object({ name, website, phone });
export const supplierUpdateSchema = z.object({ name: name.optional(), website, phone });

export type SupplierCreate = z.infer<typeof supplierCreateSchema>;
export type SupplierUpdate = z.infer<typeof supplierUpdateSchema>;

export type Supplier = {
  id: string;
  name: string;
  website: string | null;
  phone: string | null;
  contractCount: number;
  activeValue: number;
};
