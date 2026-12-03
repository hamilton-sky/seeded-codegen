import { z } from "zod";

export const products = ["car", "home", "travel"] as const;
export const causes = ["accident", "theft", "weather", "other"] as const;
export const recommendations = ["pay", "decline", "partial"] as const;
export const claimStatuses = [
  "draft",
  "submitted",
  "in-review",
  "approved",
  "denied",
  "paid",
  "withdrawn",
  "lapsed",
] as const;
export const roles = ["adjuster", "finance", "manager"] as const;

export type Role = (typeof roles)[number];
export type ClaimStatus = (typeof claimStatuses)[number];

function isRealDate(s: string): boolean {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** A calendar date written as YYYY-MM-DD. */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be a date as YYYY-MM-DD")
  .refine(isRealDate, "must be a real date");

/** An amount of money: not negative, at most two decimals. */
export const money = z
  .number()
  .finite("must be a number")
  .nonnegative("must not be negative")
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "must have at most two decimals");

/** Money is stored as whole cents. */
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}
