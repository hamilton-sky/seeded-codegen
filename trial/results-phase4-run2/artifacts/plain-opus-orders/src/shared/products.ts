import { z } from "zod";

function wholeNumber(label: string, min: number) {
  return z
    .number({
      error: (issue) =>
        issue.input === undefined || issue.input === null
          ? `${label} is required`
          : `${label} must be a whole number`,
    })
    .int({ error: `${label} must be a whole number` })
    .min(min, { error: `${label} must be ${min} or more` });
}

const name = z
  .string({ error: "Name is required" })
  .trim()
  .min(1, { error: "Name is required" });

export const productCreateSchema = z.object({
  name,
  price: wholeNumber("Price", 0),
  stock: wholeNumber("Stock", 0).optional(),
});

export const productUpdateSchema = z.object({
  name: name.optional(),
  price: wholeNumber("Price", 0).optional(),
  stock: wholeNumber("Stock", 0).optional(),
});

export type ProductCreate = z.infer<typeof productCreateSchema>;
export type ProductUpdate = z.infer<typeof productUpdateSchema>;

export type Product = {
  id: string;
  name: string;
  price: number;
  stock: number;
};
