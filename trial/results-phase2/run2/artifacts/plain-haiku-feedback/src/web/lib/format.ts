/** Average score to two decimals, or nothing when there is no feedback. */
export function formatAverage(value: number | null): string {
  return value === null ? "" : value.toFixed(2);
}

export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString();
}

export function formatList(values: readonly string[]): string {
  return values.join(", ");
}
