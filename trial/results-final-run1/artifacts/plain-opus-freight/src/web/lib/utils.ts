import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** `capacityKg` -> `Capacity kg`, `in-transit` -> `In transit`. */
export function labelOf(name: string): string {
  const words = name
    .replace(/-/g, " ")
    .replace(/(?!^)([A-Z])/g, " $1")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
