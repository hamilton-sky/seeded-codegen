/** The label of a JSON field name: `costPerUnit` -> `Cost per unit`. */
export function labelOf(field: string): string {
  const spaced = field.replace(/-/g, " ").replace(/(?<=.)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Parses typed text as a positive amount with at most `places` decimals; null if it is not one. */
export function parseAmount(text: string, max: number, places: 2 | 3): number | null {
  const trimmed = text.trim();
  const pattern = places === 2 ? /^\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,3})?$/;
  if (!pattern.test(trimmed)) return null;
  const value = Number(trimmed);
  return value > 0 && value <= max ? value : null;
}
