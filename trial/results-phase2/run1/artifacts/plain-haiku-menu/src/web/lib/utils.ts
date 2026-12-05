import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Parses a plain decimal such as "12" or "12.5" with at most `maxDecimals` places; null otherwise. */
export function parseDecimal(text: string, maxDecimals: number): number | null {
  const trimmed = text.trim();
  const pattern = new RegExp(`^\\d+(\\.\\d{1,${maxDecimals}})?$`);
  return pattern.test(trimmed) ? Number(trimmed) : null;
}
